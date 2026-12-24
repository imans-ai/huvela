import { and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { movementApplied, movementCancelled, relationshipConfirmed } from '../../people';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type EventType, defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { type OpenJourneyInput, cancelRun, startJourney } from '../engine';
import { auditSubject, findJourney } from '../engine/journeys';
import { JOURNEYS_VIEW, journeyKind, noPermission } from '../engine/kinds';
import { resolveRun } from '../engine/resolution';
import { journeysJourney } from '../engine/schema';
import { type KitLine, proposeKit } from './ports';
import { journeysMoveKit } from './schema';

/** Contract for the occupational-health publisher; the Absence is the stable trigger. */
export const occupationalReturnExpected = defineEventType('occupational-health.return.expected.v1', z.object({
  relationshipId: Id.schema, absenceId: Id.schema, effectiveDate: LocalDate.schema,
}));

type Data<T> = T extends EventType<infer D> ? D : never;

export async function openChangeJourney(ctx: CommandContext, input: OpenJourneyInput, date: LocalDate, predecessor?: Id): Promise<void> {
  const result = await resolveRun(ctx, { kind: input.kind, relationshipId: input.relationshipId, date });
  if (!result.snapshot.template || result.snapshot.items.length === 0) return;
  const opened = await startJourney(ctx, input);
  if (!opened.created || input.kind !== 'move') return;
  const lines = await proposeKit(ctx, predecessor
    ? { relationshipId: predecessor, date, toRelationshipId: input.relationshipId }
    : { relationshipId: input.relationshipId, date });
  if (lines === null) return;
  const [kit] = await ctx.tx.insert(journeysMoveKit).values({ organizationId: ctx.organization.id, journeyId: opened.journeyId, lines }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.move_kit.proposed',
    subject: auditSubject(await findJourney(ctx, opened.journeyId)),
    changes: [{ table: journeysMoveKit, id: kit!.id, fields: [journeysMoveKit.lines] }],
  });
}

export async function onMovementApplied(ctx: CommandContext, data: Data<typeof movementApplied>): Promise<void> {
  if (data.correctsMovementId || data.originArea === 'import' || data.originArea === 'opening_state') return;
  if (data.type !== 'transfer' && data.type !== 'job_change' && data.type !== 'reinstatement') return;
  const kind = data.type === 'reinstatement' ? 'return' : 'move';
  await openChangeJourney(ctx, {
    kind, relationshipId: data.relationshipId, trigger: { kind: 'movement', ref: data.movementId },
    referenceDates: { effective_date: data.effectiveDate }, proposed: kind === 'move',
  }, data.effectiveDate);
}

export async function onGroupTransferConfirmed(ctx: CommandContext, data: Data<typeof relationshipConfirmed>): Promise<void> {
  if (!data.transferredFrom) return;
  await openChangeJourney(ctx, {
    kind: 'move', relationshipId: data.relationshipId, trigger: { kind: 'movement', ref: `group-transfer:${data.relationshipId}` },
    referenceDates: { effective_date: data.startDate }, proposed: true,
  }, data.startDate, data.transferredFrom);
}

export async function onMovementCancelled(ctx: CommandContext, data: Data<typeof movementCancelled>): Promise<void> {
  const [row] = await ctx.tx.select().from(journeysJourney).where(and(
    eq(journeysJourney.organizationId, ctx.organization.id),
    eq(journeysJourney.triggerKind, 'movement'),
    eq(journeysJourney.triggerRef, data.movementId),
    inArray(journeysJourney.state, ['proposed', 'open', 'completed']),
  )).for('update');
  if (row) await cancelRun(ctx, row, 'Movement cancelled');
}

export async function onReturnExpected(ctx: CommandContext, data: Data<typeof occupationalReturnExpected>): Promise<void> {
  await openChangeJourney(ctx, {
    kind: 'return', relationshipId: data.relationshipId, trigger: { kind: 'manual', ref: `absence:${data.absenceId}` },
    referenceDates: { effective_date: data.effectiveDate },
  }, data.effectiveDate);
}

/** `null` means no kit proposal was supplied; an empty list is a confirmed empty difference. */
export const moveKit = defineQuery('journeys.moveKit', async (ctx, input: { journeyId: Id }): Promise<readonly KitLine[] | null> => {
  if (!ctx.can(JOURNEYS_VIEW)) throw noPermission(JOURNEYS_VIEW);
  const result = await readWithAccess(ctx, {
    capability: JOURNEYS_VIEW,
    subjectKind: journeyKind,
    subject: { person: journeysJourney.personId, relationship: journeysJourney.relationshipId, legalEntity: journeysJourney.legalEntityId },
    tables: journeysMoveKit,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(journeysMoveKit), ...select })
      .from(journeysMoveKit).innerJoin(journeysJourney, and(
        eq(journeysJourney.organizationId, journeysMoveKit.organizationId), eq(journeysJourney.id, journeysMoveKit.journeyId),
      )).where(and(eq(journeysMoveKit.organizationId, ctx.organization.id), eq(journeysMoveKit.journeyId, input.journeyId), where)),
  });
  return result[0]?.lines ?? null;
});
