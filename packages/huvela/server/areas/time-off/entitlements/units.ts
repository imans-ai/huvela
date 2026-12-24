/**
 * Counting a request's or an absence's quantity in its type's unit, with the facts of each date
 * from the work-pattern provider (time tracking) or, while there is none, from the calendar
 * kernel's `labour` day kind and the nominal daily duration, every such date marked
 * `calendar_assumed` so the screens say "assumed".
 *
 * `quantityOf` is the area's one counting operation: the requests group, the absence core and the
 * policies' `per_hours_worked` method all ask it, so the unit rules live in one place.
 */
import { calendarOfRelationship, isBusinessDay } from '../../../kernel/calendar';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { resolveRuleParameter } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import { Quantity } from './domain/quantity';
import { type Count, type DayFacts, type Period, type Unit, countPeriods, datesOf } from './domain/units';
import { nominalWorkdayParameter, workPattern } from './ports';

/** Eight hours, the nominal day when no Company Policy sets one (shown as assumed). */
const DEFAULT_NOMINAL_SECONDS = 8 * 3600;
const LONGEST_RANGE_DAYS = 400;

/** The nominal daily duration for a relationship on a date, as exact hours, and whether it was assumed. */
async function nominalHours(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<{ hours: Quantity; assumed: boolean }> {
  try {
    const resolution = await resolveRuleParameter(ctx, { parameter: nominalWorkdayParameter, relationshipId, date });
    if (resolution.status === 'resolved' && typeof resolution.value === 'number' && resolution.value > 0) {
      return { hours: Quantity.scale(Quantity.of(resolution.value), 1, 3600, '0.01' as Quantity, 'nearest'), assumed: false };
    }
  }
  catch {
    // An unregistered parameter or an unknown relationship falls back to the default below.
  }
  return { hours: Quantity.scale(Quantity.of(DEFAULT_NOMINAL_SECONDS), 1, 3600, '0.01' as Quantity, 'nearest'), assumed: true };
}

/**
 * The facts of every date of a range for one relationship: the provider's answer when it covers
 * the range, else the calendar's `labour` day kind with the nominal duration (`calendar_assumed`).
 * A date the calendar cannot answer (a stale dataset) is left out, which makes a count `unknown`.
 */
export async function dayFacts(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<Map<LocalDate, DayFacts>> {
  const facts = new Map<LocalDate, DayFacts>();
  if (LocalDate.daysBetween(input.from, input.to) > LONGEST_RANGE_DAYS) return facts;
  const provider = workPattern();
  if (provider) {
    const answer = await provider.workPattern(ctx, input);
    if (answer !== 'unknown') {
      for (const day of answer) {
        facts.set(day.date, {
          date: day.date,
          working: day.working && !day.restDay,
          scheduledHours: Quantity.is(day.scheduledHours) ? Quantity.parse(day.scheduledHours) : Quantity.zero,
          holiday: false,
          source: 'work_pattern',
        });
      }
      return facts;
    }
  }
  const nominal = await nominalHours(ctx, input.relationshipId, input.from);
  const calendar = await calendarOfRelationship(ctx, { relationshipId: input.relationshipId, date: input.from });
  for (const date of datesOf({ startsOn: input.from, endsOn: input.to })) {
    const reading = await isBusinessDay(ctx, { calendar, date, dayKind: 'labour' });
    if (reading.status !== 'found') continue;
    const holiday = reading.reasons.some(reason => reason.kind === 'holiday');
    facts.set(date, {
      date,
      working: reading.business,
      scheduledHours: reading.business ? nominal.hours : Quantity.zero,
      holiday,
      source: 'calendar_assumed',
    });
  }
  return facts;
}

/** The quantity of periods in a unit for one relationship, with each date's share and whether it was assumed. */
export async function quantityOf(ctx: OperationContext, input: { relationshipId: Id; unit: Unit; periods: readonly Period[] }): Promise<Count> {
  if (input.periods.length === 0) return { state: 'known', unit: input.unit, quantity: Quantity.zero, assumed: false, days: [] };
  const from = input.periods.map(period => period.startsOn).reduce((a, b) => LocalDate.min(a, b));
  const to = input.periods.map(period => period.endsOn).reduce((a, b) => LocalDate.max(a, b));
  const facts = input.unit === 'calendar_days' && input.periods.every(period => period.dayPart !== 'interval')
    ? new Map<LocalDate, DayFacts>()
    : await dayFacts(ctx, { relationshipId: input.relationshipId, from, to });
  return countPeriods(input.unit, input.periods, facts);
}

/** Hours worked in a settled range, from the provider; `null` when nobody knows (no provider, or it does not cover the range). */
export async function hoursWorked(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<Quantity | null> {
  const provider = workPattern();
  if (!provider) return null;
  const answer = await provider.hoursWorked(ctx, input);
  return answer === 'unknown' || !Quantity.is(answer) ? null : Quantity.parse(answer);
}
