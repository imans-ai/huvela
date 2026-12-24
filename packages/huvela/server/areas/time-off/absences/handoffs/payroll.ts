/**
 * What payroll pulls. Time off never computes money or names a pay item: payroll's `time_off` Input
 * Source adapts these reads into Input Facts, maps them through its Input Mapping and pins the
 * readings in its `payroll_inputs` lock.
 *
 * - `payrollFacts(ctx, { legalEntityId, from, to, asKnownAt? })`: per relationship, the believed
 *   segments in the range (ids, the absence's version, dates clipped and whole, quantity and unit,
 *   type and official code with the dataset version, the pinned treatment, provisional or final),
 *   the unjustified dates, the vacation grants (periods, days per month, days sold and the period
 *   they are paid with, the 13th-advance flag, late days, the pay-by date, the lot), the cash-outs,
 *   and the Absence Timeline readings to pin; `weeklyRest: 'uncomputed'` (time tracking owns the
 *   week). An undetermined payer or an unknown opening state is `needs_review`, never zero. The
 *   answer carries a `revision` (a hash of its content) that payroll compares at freeze, dispatch
 *   and result acceptance. `asKnownAt` answers as the records stood at an instant.
 * - `factsChangedSince(ctx, { legalEntityId, cursor, limit? })`: the change journal in a stable
 *   order, for an exporting payroll: each absence added, changed or cancelled, with the dates
 *   touched and the cursor to continue from.
 * - `journalAbsenceEvent`: the reaction that writes the journal from the area's absence events.
 *
 * These are reads for another area that has decided access for its own run (as `awayOn` is): they
 * hold the absence type, which may reveal health, and are served only to the payroll module through
 * the composition, never through a route.
 */
import { createHash } from 'node:crypto';
import { and, asc, eq, gt, inArray, lte, or } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate } from '../../../../kernel/time';
import type { TimelineReading } from '../../../../kernel/timeline';
import { resolveAbsenceType } from '../../types';
import type { Treatment } from '../ports';
import { type SegmentRow, findAbsence } from '../rows';
import { timeOffAbsence, timeOffAbsenceSegment } from '../schema';
import { absenceTimeline } from '../timelines';
import { type CashOutFact, type VacationGrantFact, cashOutsOf, vacationGrantsOf } from './seams';
import { refuse } from './errors';
import { type FactChange, timeOffFactChange } from './schema';

export interface PayrollSegmentFact {
  readonly segmentId: Id;
  readonly absenceId: Id;
  /** The absence's version when read: a segment never changes, its absence may be cancelled. */
  readonly absenceVersion: number;
  /** Clipped to the range asked. */
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** The whole segment. */
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly dayPart: SegmentRow['dayPart'];
  readonly quantity: string | null;
  readonly unit: SegmentRow['unit'];
  readonly typeCode: string;
  readonly category: string;
  /** The official code of a statutory type (eSocial motive) and the dataset version it came from. */
  readonly officialCode: string | null;
  readonly typeDataset: string | null;
  readonly treatment: Treatment;
  /** `needs_review` when the payer is undetermined (`pending`) or a count is unknown. */
  readonly status: 'provisional' | 'final' | 'needs_review';
}

export interface RelationshipPayrollFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly segments: readonly PayrollSegmentFact[];
  /** Dates of whole-day `unjustified` absences in the range. */
  readonly unjustifiedDates: readonly LocalDate[];
  readonly vacationGrants: readonly VacationGrantFact[];
  readonly cashOuts: readonly CashOutFact[];
  /** The Absence Timeline readings over the range, to pin in a Period Lock. */
  readonly readings: readonly TimelineReading<unknown>[];
  /** The weekly-rest loss is time tracking's week and the pack's rule. */
  readonly weeklyRest: 'uncomputed';
  readonly status: 'ready' | 'needs_review';
  readonly reviewReasons: readonly string[];
}

export interface PayrollFacts {
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly asKnownAt: Instant | null;
  /** A hash of the content: equal revisions mean equal facts. */
  readonly revision: string;
  readonly relationships: readonly RelationshipPayrollFacts[];
}

/** The longest range one read covers, in days (a pay year and some). */
const RANGE_MAX_DAYS = 400;

const UNKNOWN_COUNTS = (treatment: Treatment) => [treatment.serviceTimeCounts, treatment.countsForVacationAcquisition, treatment.countsForAnnualBonus, treatment.depositsDue].includes('needs_review');

/** The segments believed at an instant: recorded by then, not superseded by a row recorded by then, not removals. */
function believedAt(rows: readonly SegmentRow[], asKnownAt: Instant | null): SegmentRow[] {
  const known = asKnownAt === null ? rows : rows.filter(row => row.recordedAt <= asKnownAt);
  const superseded = new Set(known.flatMap(row => (row.supersedes ? [row.supersedes] : [])));
  return known.filter(row => !row.removed && !superseded.has(row.id));
}

/** The absences cancelled (or dismissed) by an instant, from the journal; now, from their state. */
async function closedAbsences(ctx: OperationContext, input: { legalEntityId: Id; asKnownAt: Instant | null; absenceIds: readonly Id[] }): Promise<Set<Id>> {
  if (input.absenceIds.length === 0) return new Set();
  if (input.asKnownAt === null) {
    const rows = await ctx.tx.select({ id: timeOffAbsence.id, state: timeOffAbsence.state, evidenceOnly: timeOffAbsence.evidenceOnly }).from(timeOffAbsence)
      .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, [...input.absenceIds])));
    return new Set(rows.filter(row => row.state === 'cancelled' || row.state === 'dismissed' || row.evidenceOnly).map(row => row.id));
  }
  const rows = await ctx.tx.select({ id: timeOffFactChange.factId }).from(timeOffFactChange)
    .where(and(
      eq(timeOffFactChange.organizationId, ctx.organization.id),
      eq(timeOffFactChange.change, 'cancelled'),
      inArray(timeOffFactChange.factId, [...input.absenceIds]),
      lte(timeOffFactChange.recordedAt, input.asKnownAt),
    ));
  const evidence = await ctx.tx.select({ id: timeOffAbsence.id }).from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, [...input.absenceIds]), eq(timeOffAbsence.evidenceOnly, true)));
  return new Set([...rows.map(row => row.id), ...evidence.map(row => row.id)]);
}

/** The Absence Timeline readings of a relationship over a range, one per row that holds inside it. */
async function readingsOf(ctx: OperationContext, relationshipId: Id, from: LocalDate, to: LocalDate, asKnownAt: Instant | null): Promise<TimelineReading<unknown>[]> {
  const history = await absenceTimeline.history(ctx, { subjectId: relationshipId, ...(asKnownAt ? { asKnownAt } : {}) });
  const dates = new Set<LocalDate>([from]);
  for (const row of history.rows) if (row.from > from && row.from <= to) dates.add(row.from);
  const readings: TimelineReading<unknown>[] = [];
  for (const date of [...dates].sort()) readings.push(await absenceTimeline.at(ctx, { subjectId: relationshipId, date, ...(asKnownAt ? { asKnownAt } : {}) }) as TimelineReading<unknown>);
  return readings;
}

/** Everything payroll needs about one Legal Entity's time off in a range (see the file comment). */
export const payrollFacts = defineQuery('time-off.payrollFacts', async (ctx, input: { legalEntityId: Id; from: LocalDate; to: LocalDate; asKnownAt?: Instant | null }): Promise<PayrollFacts> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const asKnownAt = input.asKnownAt ? Instant.parse(input.asKnownAt) : null;
  if (to < from || LocalDate.daysBetween(from, to) > RANGE_MAX_DAYS) throw refuse('invalid_input', 'range_too_long', ['to'], { days: RANGE_MAX_DAYS });
  const absences = await ctx.tx.select().from(timeOffAbsence)
    .where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.legalEntityId, input.legalEntityId),
      lte(timeOffAbsence.startsOn, to),
    ));
  const ids = absences.map(row => row.id);
  const closed = await closedAbsences(ctx, { legalEntityId: input.legalEntityId, asKnownAt, absenceIds: ids });
  const segments = ids.length === 0
    ? []
    : await ctx.tx.select().from(timeOffAbsenceSegment)
        .where(and(eq(timeOffAbsenceSegment.organizationId, ctx.organization.id), inArray(timeOffAbsenceSegment.absenceId, ids)))
        .orderBy(asc(timeOffAbsenceSegment.startsOn), asc(timeOffAbsenceSegment.sequence));
  const believed = believedAt(segments, asKnownAt)
    .filter(row => !closed.has(row.absenceId))
    .filter(row => row.startsOn <= to && (row.endsOn === null || row.endsOn >= from));

  const typeInfo = new Map<string, { officialCode: string | null; dataset: string | null }>();
  const byRelationship = new Map<Id, { personId: Id; segments: PayrollSegmentFact[]; unjustified: LocalDate[]; reasons: Set<string> }>();
  for (const segment of believed) {
    const absence = absences.find(row => row.id === segment.absenceId);
    if (!absence) continue;
    const key = `${absence.typeCode}@${absence.legalEntityId}`;
    if (!typeInfo.has(key)) {
      const type = await resolveAbsenceType(ctx, { code: absence.typeCode, legalEntityId: absence.legalEntityId, on: absence.startsOn }).catch(() => null);
      typeInfo.set(key, { officialCode: type?.officialCode ?? null, dataset: type?.pin ? `${type.pin.key}@${type.pin.version}` : null });
    }
    const info = typeInfo.get(key)!;
    const entry = byRelationship.get(absence.relationshipId) ?? { personId: absence.personId, segments: [], unjustified: [], reasons: new Set<string>() };
    const treatment = segment.treatment;
    const review = treatment.payer === 'pending' || UNKNOWN_COUNTS(treatment) || segment.endsOn === null;
    if (treatment.payer === 'pending') entry.reasons.add('payer_pending');
    if (UNKNOWN_COUNTS(treatment)) entry.reasons.add('treatment_unknown');
    if (segment.endsOn === null) entry.reasons.add('open_end');
    const clippedFrom = LocalDate.max(segment.startsOn, from);
    const clippedTo = segment.endsOn === null ? to : LocalDate.min(segment.endsOn, to);
    entry.segments.push({
      segmentId: segment.id,
      absenceId: absence.id,
      absenceVersion: absence.version,
      from: clippedFrom,
      to: clippedTo,
      startsOn: segment.startsOn,
      endsOn: segment.endsOn,
      dayPart: segment.dayPart,
      quantity: segment.quantity,
      unit: segment.unit,
      typeCode: absence.typeCode,
      category: absence.category,
      officialCode: info.officialCode,
      typeDataset: info.dataset,
      treatment,
      status: review ? 'needs_review' : segment.status,
    });
    if (absence.category === 'unjustified' && segment.dayPart === 'full') {
      for (let date = clippedFrom; date <= clippedTo; date = LocalDate.addDays(date, 1)) entry.unjustified.push(date);
    }
    byRelationship.set(absence.relationshipId, entry);
  }

  const grants = await vacationGrantsOf(ctx, { legalEntityId: input.legalEntityId, from, to });
  const cashOuts = await cashOutsOf(ctx, { legalEntityId: input.legalEntityId, from, to, asKnownAt });
  for (const grant of grants) if (!byRelationship.has(grant.relationshipId)) byRelationship.set(grant.relationshipId, { personId: grant.personId, segments: [], unjustified: [], reasons: new Set() });
  for (const cash of cashOuts) if (!byRelationship.has(cash.relationshipId)) byRelationship.set(cash.relationshipId, { personId: cash.personId, segments: [], unjustified: [], reasons: new Set() });

  const relationships: RelationshipPayrollFacts[] = [];
  for (const [relationshipId, entry] of [...byRelationship].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const readings = await readingsOf(ctx, relationshipId, from, to, asKnownAt);
    if (readings.some(reading => reading.state === 'unknown')) entry.reasons.add('opening_state_unknown');
    relationships.push({
      relationshipId,
      personId: entry.personId,
      segments: entry.segments,
      unjustifiedDates: [...new Set(entry.unjustified)].sort(),
      vacationGrants: grants.filter(grant => grant.relationshipId === relationshipId),
      cashOuts: cashOuts.filter(cash => cash.relationshipId === relationshipId),
      readings,
      weeklyRest: 'uncomputed',
      status: entry.reasons.size > 0 ? 'needs_review' : 'ready',
      reviewReasons: [...entry.reasons].sort(),
    });
  }
  const content = JSON.stringify(relationships.map(item => ({ ...item, readings: item.readings.map(reading => (reading.state === 'known' ? reading.id : 'unknown')) })));
  return {
    legalEntityId: input.legalEntityId,
    from,
    to,
    asKnownAt,
    revision: createHash('sha256').update(content).digest('hex').slice(0, 32),
    relationships,
  };
});

// ---------------------------------------------------------------------------------------------
// The change journal

export interface FactChangeItem {
  readonly cursor: string;
  readonly factKind: 'absence';
  readonly factId: Id;
  readonly change: FactChange;
  readonly relationshipId: Id;
  readonly touchedFrom: LocalDate;
  readonly touchedTo: LocalDate | null;
  readonly recordedAt: Instant;
}

const cursorOf = (row: { recordedAt: Instant; id: Id }) => `${row.recordedAt}|${row.id}`;

function parseCursor(cursor: string | null | undefined): { recordedAt: Instant; id: Id } | null {
  if (!cursor) return null;
  const [at, id] = cursor.split('|');
  if (!at || !id) return null;
  return { recordedAt: Instant.parse(at), id: id as Id };
}

/**
 * The journal after a cursor, in a stable order, at most `limit` (default 500). A change committed
 * late may carry an earlier `recordedAt` than one already read: an exporter re-reads the last
 * minutes (see `DRAFT-NOTES.md`).
 */
export const factsChangedSince = defineQuery('time-off.factsChangedSince', async (ctx, input: { legalEntityId: Id; cursor?: string | null; limit?: number | null }): Promise<{ readonly items: readonly FactChangeItem[]; readonly next: string | null }> => {
  const after = parseCursor(input.cursor);
  const limit = Math.min(Math.max(input.limit ?? 500, 1), 2000);
  const rows = await ctx.tx.select().from(timeOffFactChange)
    .where(and(
      eq(timeOffFactChange.organizationId, ctx.organization.id),
      eq(timeOffFactChange.legalEntityId, input.legalEntityId),
      ...(after ? [or(gt(timeOffFactChange.recordedAt, after.recordedAt), and(eq(timeOffFactChange.recordedAt, after.recordedAt), gt(timeOffFactChange.id, after.id)))!] : []),
    ))
    .orderBy(asc(timeOffFactChange.recordedAt), asc(timeOffFactChange.id))
    .limit(limit);
  const items = rows.map(row => ({
    cursor: cursorOf(row),
    factKind: row.factKind,
    factId: row.factId,
    change: row.change,
    relationshipId: row.relationshipId,
    touchedFrom: row.touchedFrom,
    touchedTo: row.touchedTo,
    recordedAt: row.recordedAt,
  }));
  const last = items[items.length - 1];
  return { items, next: last ? last.cursor : input.cursor ?? null };
});

/** Writes the journal row of one absence event. Idempotent per event. */
export async function journalAbsenceEvent(ctx: CommandContext, input: { eventId: Id; absenceId: Id; change: FactChange; touchedFrom: LocalDate; touchedTo: LocalDate | null }): Promise<void> {
  const absence = await findAbsence(ctx, input.absenceId);
  await ctx.tx.insert(timeOffFactChange).values({
    organizationId: ctx.organization.id,
    legalEntityId: absence.legalEntityId,
    relationshipId: absence.relationshipId,
    factKind: 'absence',
    factId: absence.id,
    change: input.change,
    touchedFrom: input.touchedFrom,
    touchedTo: input.touchedTo,
    eventId: input.eventId,
    recordedAt: ctx.clock.now(),
  }).onConflictDoNothing({ target: [timeOffFactChange.organizationId, timeOffFactChange.eventId] });
}
