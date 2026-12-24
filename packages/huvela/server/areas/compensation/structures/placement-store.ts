/**
 * Where the Pay Placement is kept: the subject rows (one per relationship that has a placement,
 * with the Person and Legal Entity the `people` area records, so audit events and the privacy
 * handlers find them) and the Timeline `compensation.pay_placement`, whose every row has a Movement
 * or an Import Run as its origin. Its audit events name the changed fields only. Internal to the
 * group: the fact group (`placement.ts`) writes, the range reads (`subjects.ts`) read.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import { type SubjectAnchors, type TimelineReading, defineTimeline } from '../../../kernel/timeline';
import { facts, relationshipKind } from '../../people';
import type { PayPlacementFact } from './domain/placement';
import { compensationPayPlacement, compensationPlacementSubject } from './schema';

async function anchors(ctx: OperationContext, relationshipId: Id): Promise<SubjectAnchors> {
  const [row] = await ctx.tx.select({ personId: compensationPlacementSubject.personId, legalEntityId: compensationPlacementSubject.legalEntityId })
    .from(compensationPlacementSubject)
    .where(and(eq(compensationPlacementSubject.organizationId, ctx.organization.id), eq(compensationPlacementSubject.relationshipId, relationshipId)))
    .limit(1);
  return { employmentRelationshipId: relationshipId, ...(row ? { personId: row.personId, legalEntityId: row.legalEntityId } : {}) };
}

/** The Pay Placement. Audit actions `compensation.pay_placement.changed` and `.corrected`. */
export const placementTimeline = defineTimeline({
  name: 'compensation.pay_placement',
  table: compensationPayPlacement,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

type Row = { readonly stepCode: string | null; readonly gradeOverrideId: Id | null; readonly overrideReason: string | null };

export const factOf = (row: Row): PayPlacementFact => ({
  stepCode: row.stepCode,
  gradeOverride: row.gradeOverrideId ? { gradeId: row.gradeOverrideId, reason: row.overrideReason ?? '' } : null,
});

export const rowOf = (fact: PayPlacementFact): Row => ({
  stepCode: fact.stepCode,
  gradeOverrideId: (fact.gradeOverride?.gradeId ?? null) as Id | null,
  overrideReason: fact.gradeOverride?.reason ?? null,
});

/** The placements of many relationships on a date, as known now or at an instant. */
export async function readPlacements(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TimelineReading<PayPlacementFact>>> {
  if (input.relationshipIds.length === 0) return new Map();
  const readings = await placementTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  return new Map([...readings].map(([id, reading]) => {
    const typed = reading as TimelineReading<Row>;
    return [id, typed.state === 'known' ? { ...typed, value: factOf(typed.value) } : typed];
  }));
}

export interface PlacementSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** The subject rows of some relationships. */
export async function placementSubjects(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Map<Id, PlacementSubject>> {
  if (relationshipIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(compensationPlacementSubject)
    .where(and(eq(compensationPlacementSubject.organizationId, ctx.organization.id), inArray(compensationPlacementSubject.relationshipId, [...relationshipIds])));
  return new Map(rows.map(row => [row.relationshipId, { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId }]));
}

/** The subject row of a relationship, created from the `people` area's record when missing (a hire's draft counts), with its own audit event. */
export async function ensurePlacementSubject(ctx: CommandContext, relationshipId: Id, date: LocalDate): Promise<PlacementSubject> {
  const found = (await placementSubjects(ctx, [relationshipId])).get(relationshipId);
  if (found) return found;
  const view = await facts(ctx, { relationshipId, date, groups: [] });
  const subject: PlacementSubject = { relationshipId, personId: view.personId, legalEntityId: view.legalEntityId };
  const [created] = await ctx.tx.insert(compensationPlacementSubject).values({ organizationId: ctx.organization.id, ...subject }).onConflictDoNothing().returning({ id: compensationPlacementSubject.id });
  if (created) {
    await recordAuditEvent(ctx, {
      action: 'compensation.placement_subject.created',
      subject: { kind: relationshipKind, id: relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: relationshipId },
      changes: [{ table: compensationPlacementSubject, id: created.id, fields: [compensationPlacementSubject.relationshipId, compensationPlacementSubject.personId, compensationPlacementSubject.legalEntityId] }],
    });
  }
  return subject;
}
