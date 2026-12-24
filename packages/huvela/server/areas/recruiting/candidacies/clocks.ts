/**
 * The service clocks of Candidacies, computed when read. There is one, the stage dwell clock: the
 * business days an active Candidacy has waited in its stage, against the stage's expected business
 * days, owned by the Opening's lead recruiter. There are no scorecard or review clocks.
 *
 * Business days are the `labour` days of the calendar of the requisition's Establishment, or of
 * the Opening's Legal Entity when the requisition names none (or the Establishment is not open);
 * past the pack's coverage the clock is `unknown`. Dates are local to the calendar.
 * The flags pause the clock (`domain/clocks.ts`).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type Calendar, addBusinessDays, calendarOfEstablishment, calendarOfLegalEntity } from '../../../kernel/calendar';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, today } from '../../../kernel/time';
import { recruitingOpening, recruitingOpeningStage } from '../openings/schema';
import { recruitingRequisition } from '../requisitions/schema';
import type { CandidacyRow } from './access';
import { type PauseSpan, type StageClockValue, stageClock } from './domain/clocks';
import { recruitingCandidacyPause } from './schema';

/** A Candidacy's stage clock as the screens read it. */
export type StageClock
  = | StageClockValue
    | { readonly status: 'unknown'; readonly elapsed: null; readonly expected: number | null; readonly overdue: false };

type ClockRow = Pick<CandidacyRow, 'id' | 'openingId' | 'legalEntityId' | 'stageId' | 'stageEnteredAt' | 'state'>;

/** Where each Opening's business days come from: its requisition's Establishment, else its Legal Entity. */
async function placesOf(ctx: OperationContext, openingIds: readonly Id[]): Promise<Map<Id, { establishmentId: Id | null; legalEntityId: Id }>> {
  const rows = await ctx.tx.select({ id: recruitingOpening.id, legalEntityId: recruitingOpening.legalEntityId, establishmentId: recruitingRequisition.establishmentId })
    .from(recruitingOpening)
    .innerJoin(recruitingRequisition, and(eq(recruitingRequisition.organizationId, recruitingOpening.organizationId), eq(recruitingRequisition.id, recruitingOpening.requisitionId)))
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), inArray(recruitingOpening.id, [...openingIds])));
  return new Map(rows.map(row => [row.id, { establishmentId: row.establishmentId, legalEntityId: row.legalEntityId }]));
}

async function calendarOf(ctx: OperationContext, place: { establishmentId: Id | null; legalEntityId: Id }): Promise<Calendar> {
  if (place.establishmentId) {
    try {
      return await calendarOfEstablishment(ctx, { establishmentId: place.establishmentId });
    }
    catch (error) {
      // An Establishment not open (or gone) counts on its Legal Entity's calendar.
      if (!HuvelaError.is(error)) throw error;
    }
  }
  return calendarOfLegalEntity(ctx, { legalEntityId: place.legalEntityId });
}

/** The dates from `from` to `to` that are not business days, or `null` past the calendar's coverage. */
async function closedDaysOf(ctx: OperationContext, calendar: Calendar, from: LocalDate, to: LocalDate): Promise<ReadonlySet<LocalDate> | null> {
  const span = LocalDate.daysBetween(from, to);
  if (span <= 0) return new Set();
  // Counting `span` business days walks at least to `to`; every day it passed over is closed.
  const walked = await addBusinessDays(ctx, { calendar, from, days: span, dayKind: 'labour' });
  if (walked.status !== 'found') return null;
  return new Set(walked.skipped.map(day => day.date));
}

/** The stage clocks of the active Candidacies among `rows`, on today. */
export async function stageClocks(ctx: OperationContext, rows: readonly ClockRow[]): Promise<ReadonlyMap<Id, StageClock>> {
  const active = rows.filter(row => row.state === 'active');
  const out = new Map<Id, StageClock>();
  if (active.length === 0) return out;
  const stages = await ctx.tx.select({ id: recruitingOpeningStage.id, expectedDays: recruitingOpeningStage.expectedDays }).from(recruitingOpeningStage)
    .where(and(eq(recruitingOpeningStage.organizationId, ctx.organization.id), inArray(recruitingOpeningStage.id, [...new Set(active.map(row => row.stageId))])));
  const expected = new Map(stages.map(stage => [stage.id, stage.expectedDays]));
  const pauses = await ctx.tx.select().from(recruitingCandidacyPause)
    .where(and(eq(recruitingCandidacyPause.organizationId, ctx.organization.id), inArray(recruitingCandidacyPause.candidacyId, active.map(row => row.id))));
  const places = await placesOf(ctx, [...new Set(active.map(row => row.openingId))]);
  const byCalendar = new Map<string, { place: { establishmentId: Id | null; legalEntityId: Id }; rows: ClockRow[] }>();
  for (const row of active) {
    const place = places.get(row.openingId) ?? { establishmentId: null, legalEntityId: row.legalEntityId };
    const key = place.establishmentId ? `e:${place.establishmentId}` : `l:${place.legalEntityId}`;
    const group = byCalendar.get(key) ?? { place, rows: [] };
    group.rows.push(row);
    byCalendar.set(key, group);
  }
  for (const group of byCalendar.values()) {
    const calendar = await calendarOf(ctx, group.place);
    const on = today(ctx.clock, calendar.timeZone);
    const dateOf = (instant: Instant): LocalDate => Instant.inZone(instant, calendar.timeZone).date;
    const earliest = group.rows.map(row => dateOf(row.stageEnteredAt)).reduce((a, b) => LocalDate.min(a, b));
    const closedDays = await closedDaysOf(ctx, calendar, earliest, on);
    for (const row of group.rows) {
      const target = expected.get(row.stageId) ?? null;
      if (closedDays === null) {
        out.set(row.id, { status: 'unknown', elapsed: null, expected: target, overdue: false });
        continue;
      }
      const spans: PauseSpan[] = pauses
        .filter(pause => pause.candidacyId === row.id && (pause.toAt === null || !Instant.isBefore(pause.toAt, row.stageEnteredAt)))
        .map(pause => ({ from: dateOf(pause.fromAt), to: pause.toAt === null ? null : dateOf(pause.toAt) }));
      out.set(row.id, stageClock({ enteredOn: dateOf(row.stageEnteredAt), today: on, expected: target, closedDays, pauses: spans }));
    }
  }
  return out;
}
