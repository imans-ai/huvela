/**
 * Applying treatment (ADR 0041, ADR 0044): what happens when a Treatment Request, a bulk
 * Justification or a Declared Time takes effect. Nothing is written to the Recorder Journal: the
 * operations and Justifications are stamped `applied_at` (and become immutable), the write is
 * reported to its Watched Stream so that a closed Time Sheet gets a Period Impact, the day is
 * marked dirty so that the calculation reads the treatment, the outbox announces it, and a worker
 * whose day someone else treated is told.
 *
 * Also the day's basis: the punches around the Operational Day and the treatment already applied to
 * it, hashed into the fingerprint a request is made against. An approval of a request whose basis
 * changed meanwhile is not applied mechanically: the request becomes `needs_revision`.
 */
import { and, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id, SubjectKind } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { punches } from '../../timeclock';
import { type KnownMark, basisText } from './domain/requests';
import { declaredTimeApplied, treatmentApplied } from './events';
import { declaredTimeKind, declaredTimeStream, justificationKind, treatmentRequestKind, treatmentStream } from './kinds';
import { treatmentByOtherType } from './notices';
import {
  worktimeDeclaredTime, worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest,
} from './schema';
import { actorId, sha256Hex, touchDay } from './shared';

export type TreatmentRequestRow = typeof worktimeTreatmentRequest.$inferSelect;
export type DeclaredTimeRow = typeof worktimeDeclaredTime.$inferSelect;

/** The audit subject of a request or a Declared Time. */
export const auditSubjectOf = (kind: string, row: { id: Id; personId: Id; relationshipId: Id; legalEntityId: Id }) => ({
  kind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

/** The relationship's punches whose local date is the day or a neighbour (a night shift crosses midnight). */
export async function marksAround(ctx: OperationContext, relationshipId: Id, day: LocalDate): Promise<KnownMark[]> {
  const rows = await punches(ctx, { relationshipIds: [relationshipId], from: LocalDate.addDays(day, -1), to: LocalDate.addDays(day, 1) });
  return rows.map(row => ({ journalId: row.journalId, punchedAt: row.punchedAt }));
}

/** The fingerprint of a day's inputs now: marks around it, applied operations around it and the day's applied Declared Time. */
export async function basisFingerprint(ctx: OperationContext, relationshipId: Id, day: LocalDate, marks?: readonly KnownMark[]): Promise<string> {
  const around = marks ?? await marksAround(ctx, relationshipId, day);
  const operations = await ctx.tx.select({ id: worktimeTreatmentOperation.id }).from(worktimeTreatmentOperation)
    .where(and(
      eq(worktimeTreatmentOperation.organizationId, ctx.organization.id),
      eq(worktimeTreatmentOperation.relationshipId, relationshipId),
      gte(worktimeTreatmentOperation.operationalDay, LocalDate.addDays(day, -1)),
      lte(worktimeTreatmentOperation.operationalDay, LocalDate.addDays(day, 1)),
      isNotNull(worktimeTreatmentOperation.appliedAt),
    ));
  const declared = await ctx.tx.select({ id: worktimeDeclaredTime.id }).from(worktimeDeclaredTime)
    .where(and(
      eq(worktimeDeclaredTime.organizationId, ctx.organization.id),
      eq(worktimeDeclaredTime.relationshipId, relationshipId),
      eq(worktimeDeclaredTime.operationalDay, day),
      eq(worktimeDeclaredTime.state, 'applied'),
    ));
  return sha256Hex(basisText({ marks: around, appliedOperationIds: operations.map(row => row.id), declaredIds: declared.map(row => row.id) }));
}

/** Reports a treatment write on a day to its Watched Stream, marks the day dirty and announces it. */
async function announceDay(ctx: CommandContext, input: { kind: SubjectKind; requestId: Id | null; relationshipId: Id; legalEntityId: Id; day: LocalDate; causeId: Id }): Promise<void> {
  await reportWrite(ctx, {
    stream: treatmentStream.name,
    subjectId: input.relationshipId,
    from: input.day,
    to: LocalDate.addDays(input.day, 1),
    cause: { kind: input.requestId ? 'treatment_request' : 'justification', id: input.causeId },
  });
  await touchDay(ctx, { relationshipId: input.relationshipId, legalEntityId: input.legalEntityId, day: input.day, cause: 'treatment' });
  await publish(ctx, treatmentApplied, {
    subject: { kind: input.kind, id: input.causeId },
    legalEntityId: input.legalEntityId,
    data: { requestId: input.requestId, relationshipId: input.relationshipId, operationalDay: input.day },
  });
}

/**
 * Applies a request whose content is final: stamps its operations and Justifications, moves it to
 * `applied`, records the audit event the caller names, reports and announces the day, and tells the
 * worker when someone else made it.
 */
export async function applyRequest(ctx: CommandContext, row: TreatmentRequestRow, how: { readonly action: string; readonly reason?: string | null }): Promise<TreatmentRequestRow> {
  const now = ctx.clock.now();
  await ctx.tx.update(worktimeTreatmentOperation).set({ appliedAt: now })
    .where(and(eq(worktimeTreatmentOperation.organizationId, ctx.organization.id), eq(worktimeTreatmentOperation.requestId, row.id)));
  await ctx.tx.update(worktimeJustification).set({ appliedAt: now })
    .where(and(eq(worktimeJustification.organizationId, ctx.organization.id), eq(worktimeJustification.requestId, row.id)));
  const [applied] = await ctx.tx.update(worktimeTreatmentRequest)
    .set({ state: 'applied', appliedAt: now, appliedBy: actorId(ctx), decidedAt: row.decidedAt ?? now, version: row.version + 1 })
    .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, row.id)))
    .returning();
  if (!applied) throw new TypeError(`Treatment Request ${row.id} vanished while it was applied`);
  await recordAuditEvent(ctx, {
    action: how.action,
    subject: auditSubjectOf(treatmentRequestKind, row),
    ...(how.reason ? { reason: how.reason } : {}),
    changes: [{ table: worktimeTreatmentRequest, id: row.id, fields: [{ column: worktimeTreatmentRequest.state, from: row.state, to: 'applied' }, worktimeTreatmentRequest.appliedAt] }],
  });
  await announceDay(ctx, { kind: treatmentRequestKind, requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, causeId: row.id });
  if (row.origin !== 'worker') {
    await emit(ctx, {
      type: treatmentByOtherType,
      recipients: [{ personId: row.personId }],
      subject: { kind: treatmentRequestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      params: { dayOn: row.operationalDay },
      key: `worktime.treatment_by_other:${row.id}`,
    });
  }
  return applied;
}

/** Announces bulk Justifications applied directly by HR, one report per relationship and day. */
export async function announceJustifications(ctx: CommandContext, items: readonly { id: Id; relationshipId: Id; legalEntityId: Id; day: LocalDate }[]): Promise<void> {
  const seen = new Set<string>();
  for (const item of items) {
    const key = `${item.relationshipId}|${item.day}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await announceDay(ctx, { kind: justificationKind, requestId: null, relationshipId: item.relationshipId, legalEntityId: item.legalEntityId, day: item.day, causeId: item.id });
  }
}

/** Applies a Declared Time: it counts as worked from now on; reported, dirtied, announced, the worker told when someone else declared it. */
export async function applyDeclaredTime(ctx: CommandContext, row: DeclaredTimeRow, how: { readonly action: string; readonly reason?: string | null }): Promise<DeclaredTimeRow> {
  const now = ctx.clock.now();
  const [applied] = await ctx.tx.update(worktimeDeclaredTime)
    .set({ state: 'applied', appliedAt: now, decidedAt: row.decidedAt ?? now, version: row.version + 1 })
    .where(and(eq(worktimeDeclaredTime.organizationId, ctx.organization.id), eq(worktimeDeclaredTime.id, row.id)))
    .returning();
  if (!applied) throw new TypeError(`Declared Time ${row.id} vanished while it was applied`);
  await recordAuditEvent(ctx, {
    action: how.action,
    subject: auditSubjectOf(declaredTimeKind, row),
    ...(how.reason ? { reason: how.reason } : {}),
    changes: [{ table: worktimeDeclaredTime, id: row.id, fields: [{ column: worktimeDeclaredTime.state, from: row.state, to: 'applied' }] }],
  });
  await reportWrite(ctx, {
    stream: declaredTimeStream.name,
    subjectId: row.relationshipId,
    from: row.operationalDay,
    to: LocalDate.addDays(row.operationalDay, 1),
    cause: { kind: 'declared_time', id: row.id },
  });
  await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'declared_time' });
  await publish(ctx, declaredTimeApplied, {
    subject: { kind: declaredTimeKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { declaredTimeId: row.id, relationshipId: row.relationshipId, operationalDay: row.operationalDay },
  });
  if (row.origin !== 'worker') {
    await emit(ctx, {
      type: treatmentByOtherType,
      recipients: [{ personId: row.personId }],
      subject: { kind: declaredTimeKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      params: { dayOn: row.operationalDay },
      key: `worktime.declared_by_other:${row.id}`,
    });
  }
  return applied;
}

/** Requests that are still open on the same relationship and day (locked), for superseding. */
export async function openRequestsOn(ctx: CommandContext, relationshipId: Id, day: LocalDate, except: Id | null): Promise<TreatmentRequestRow[]> {
  const rows = await ctx.tx.select().from(worktimeTreatmentRequest)
    .where(and(
      eq(worktimeTreatmentRequest.organizationId, ctx.organization.id),
      eq(worktimeTreatmentRequest.relationshipId, relationshipId),
      eq(worktimeTreatmentRequest.operationalDay, day),
      inArray(worktimeTreatmentRequest.state, ['draft', 'requested', 'needs_revision']),
    ))
    .for('update');
  return rows.filter(row => row.id !== except);
}
