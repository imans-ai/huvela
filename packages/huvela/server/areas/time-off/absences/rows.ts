/**
 * The group's own row reads: one absence (locked for a write), the segments believed now of some
 * absences or of a relationship, and the lock that serialises writers about one relationship.
 * Internal to the group: other code reads through the entry point.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { CurrentSegment } from './domain/segments';
import { notFound } from './errors';
import { type AbsenceState, timeOffAbsence, timeOffAbsenceSegment } from './schema';

export type AbsenceRow = typeof timeOffAbsence.$inferSelect;
export type SegmentRow = typeof timeOffAbsenceSegment.$inferSelect;

/** The states whose segments say the person is away: a report waiting for HR already counts. */
export const LIVE_STATES: readonly AbsenceState[] = ['reported', 'confirmed'];

export async function findAbsence(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AbsenceRow> {
  const query = ctx.tx.select().from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('absence');
  return row;
}

/**
 * Serialises every write about one relationship's absences for the rest of the transaction, so
 * that two recordings cannot both pass the overlap check. The Timeline kernel serialises its own
 * writes; this covers the check before them.
 */
export async function lockRelationship(ctx: OperationContext, relationshipId: Id): Promise<void> {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`time-off:${ctx.organization.id}:${relationshipId}`}, 0))`);
}

/** Segments not superseded by a later row and not removals. */
function believed(): SQL {
  return and(
    eq(timeOffAbsenceSegment.removed, false),
    sql`not exists (select 1 from ${timeOffAbsenceSegment} as "later_segment" where "later_segment"."organization_id" = ${timeOffAbsenceSegment.organizationId} and "later_segment"."supersedes" = ${timeOffAbsenceSegment.id})`,
  )!;
}

/** The believed segments of some absences, in date order. */
export async function segmentsOf(ctx: OperationContext, absenceIds: readonly Id[]): Promise<SegmentRow[]> {
  if (absenceIds.length === 0) return [];
  return ctx.tx.select().from(timeOffAbsenceSegment)
    .where(and(eq(timeOffAbsenceSegment.organizationId, ctx.organization.id), inArray(timeOffAbsenceSegment.absenceId, [...absenceIds]), believed()))
    .orderBy(asc(timeOffAbsenceSegment.startsOn), asc(timeOffAbsenceSegment.sequence));
}

/** Every segment of an absence ever recorded, superseded ones included, oldest first: its history. */
export async function segmentHistoryOf(ctx: OperationContext, absenceId: Id): Promise<SegmentRow[]> {
  return ctx.tx.select().from(timeOffAbsenceSegment)
    .where(and(eq(timeOffAbsenceSegment.organizationId, ctx.organization.id), eq(timeOffAbsenceSegment.absenceId, absenceId)))
    .orderBy(asc(timeOffAbsenceSegment.recordedAt), asc(timeOffAbsenceSegment.sequence));
}

/** A believed segment of a live absence, as the projection and the overlap check see it, with its absence's state. */
export interface LiveSegment extends CurrentSegment {
  readonly row: SegmentRow;
  readonly absence: AbsenceRow;
}

/**
 * The believed segments of the live absences of some relationships that the Timeline projects:
 * not cancelled or dismissed, not kept as evidence only. `except` leaves one absence out (the one
 * being rewritten).
 */
export async function liveSegmentsOf(ctx: OperationContext, relationshipIds: readonly Id[], options: { except?: Id | null } = {}): Promise<LiveSegment[]> {
  if (relationshipIds.length === 0) return [];
  const rows = await ctx.tx.select({ segment: timeOffAbsenceSegment, absence: timeOffAbsence })
    .from(timeOffAbsenceSegment)
    .innerJoin(timeOffAbsence, and(eq(timeOffAbsence.organizationId, timeOffAbsenceSegment.organizationId), eq(timeOffAbsence.id, timeOffAbsenceSegment.absenceId)))
    .where(and(
      eq(timeOffAbsenceSegment.organizationId, ctx.organization.id),
      inArray(timeOffAbsenceSegment.relationshipId, [...relationshipIds]),
      inArray(timeOffAbsence.state, [...LIVE_STATES]),
      eq(timeOffAbsence.evidenceOnly, false),
      believed(),
    ))
    .orderBy(asc(timeOffAbsenceSegment.startsOn), asc(timeOffAbsenceSegment.sequence));
  return rows
    .filter(({ absence }) => absence.id !== options.except)
    .map(({ segment, absence }) => ({
      id: segment.id,
      absenceId: segment.absenceId,
      startsOn: segment.startsOn,
      endsOn: segment.endsOn,
      dayPart: segment.dayPart,
      startTime: segment.startTime,
      endTime: segment.endTime,
      row: segment,
      absence,
    }));
}
