/**
 * The pure part of the calendar screens: what the routes answer (client code never imports server
 * types, ADR 0010), the copy each rule, reason and coverage maps to, and the add-day form's state,
 * schema and route input. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export type DayKind = 'labour' | 'banking';
export type HolidayScope = 'national' | 'subdivision' | 'municipal' | 'employer';
export type CoverageLevel = 'national' | 'subdivision' | 'municipal';
export type CoverageStatus = 'pack' | 'organization' | 'unknown' | 'not_applicable';
export type OrganizationDayKind = 'public_holiday' | 'employer_observed';
export const ORGANIZATION_DAY_KINDS: readonly OrganizationDayKind[] = ['public_holiday', 'employer_observed'];
export const COVERAGE_LEVELS: readonly CoverageLevel[] = ['national', 'subdivision', 'municipal'];

export interface Holiday {
  readonly date: string;
  readonly scope: HolidayScope;
  readonly origin: 'pack' | 'organization';
  readonly name: { readonly key: string } | { readonly text: string };
  readonly source: string | null;
  readonly unconfirmed: string | null;
  readonly day: { readonly id: string; readonly version: number } | null;
}

export interface CalendarRef {
  readonly legalEntity: { readonly id: string; readonly name: string; readonly country: string };
  readonly establishment: { readonly id: string; readonly name: string } | null;
  readonly jurisdiction: { readonly country: string; readonly subdivision: string | null; readonly municipalityCode: string | null };
  readonly timeZone: string;
  readonly fallback: boolean;
}

export interface DatasetPin {
  readonly pack: string;
  readonly release: string;
  readonly key: string;
  readonly version: string;
  readonly hash: string;
}

/** What a day kind means in the calendar's country, as its Country Pack defines it. */
export interface DayKindDefinition {
  /** ISO weekdays (1 Monday … 7 Sunday) that are never business days of this kind. */
  readonly restDays: readonly number[];
  readonly closedBy: readonly HolidayScope[];
  /** The legal source of the definition. */
  readonly source: string;
}

/** `GET /api/huvela/ui/calendar/year`. */
export interface CalendarYearFound {
  readonly status: 'found';
  readonly year: number;
  readonly calendar: CalendarRef;
  readonly pack: string;
  readonly dayKinds: Readonly<Record<DayKind, DayKindDefinition>>;
  readonly holidays: readonly Holiday[];
  readonly coverage: Readonly<Record<CoverageLevel, CoverageStatus>>;
  readonly versions: readonly DatasetPin[];
}

export interface CalendarYearStale {
  readonly status: 'stale_dataset';
  readonly year: number;
  readonly calendar: CalendarRef;
  readonly pack: string;
  readonly key: string;
  readonly release: string;
  readonly coverageUntil: string;
}

export type CalendarYearView
  = | CalendarYearFound
    | CalendarYearStale;

/** `POST /api/huvela/ui/calendar/days` and `DELETE /api/huvela/ui/calendar/days/[id]`. */
export interface CalendarDayRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly date: string;
  readonly kind: OrganizationDayKind;
  readonly label: string;
  readonly source: string | null;
  readonly removed: boolean;
  readonly version: number;
}

// ---------------------------------------------------------------------------------------------
// Deadlines, as an area's route returns them

export type DayReason
  = | { readonly kind: 'rest_day'; readonly dayOfWeek: number }
    | { readonly kind: 'holiday'; readonly holiday: Holiday };

export interface DayFacts {
  readonly date: string;
  readonly business: boolean;
  readonly reasons: readonly DayReason[];
  readonly holidays: readonly Holiday[];
}

export type Shift = 'none' | 'earlier' | 'later';

export interface DeadlineRule {
  readonly kind: 'relative' | 'day_of_month' | 'last_business_day' | 'earliest_of' | 'latest_of';
  readonly amount?: number;
  readonly unit?: 'calendar_days' | 'business_days';
  readonly direction?: 'after' | 'before';
  readonly day?: number;
  readonly months?: number;
  readonly dayKind?: DayKind;
  readonly shift?: Shift;
  readonly rules?: readonly DeadlineRule[];
}

export interface DeadlineStep {
  readonly rule: DeadlineRule;
  readonly anchor: string;
  readonly start: string;
  readonly date: string;
  readonly skipped: readonly DayFacts[];
  readonly candidates: readonly DeadlineStep[];
  readonly chosen: number | null;
}

export interface CoverageWarning {
  readonly year: number;
  readonly level: CoverageLevel;
}

/** What `deadline` answers on the server, as an area passes it to the screen. */
export interface DeadlineView {
  readonly status: 'found';
  readonly date: string;
  readonly explanation: DeadlineStep;
  readonly versions: readonly DatasetPin[];
  readonly warnings: readonly CoverageWarning[];
}

/** A copy key and its parameters. */
export interface Copy {
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
}

const RULES = 'huvela.calendar.explanation.rules';

/** One sentence that says what a rule asks, without its result. */
export function ruleCopy(rule: DeadlineRule): Copy {
  const dayKind = rule.dayKind ?? 'labour';
  switch (rule.kind) {
    case 'relative':
      return {
        key: `${RULES}.relative_${rule.unit ?? 'calendar_days'}_${rule.direction ?? 'after'}`,
        params: { amount: rule.amount ?? 0, dayKind },
      };
    case 'day_of_month':
      return { key: `${RULES}.day_of_month_${rule.shift ?? 'none'}`, params: { day: rule.day ?? 1, months: rule.months ?? 0, dayKind } };
    case 'last_business_day':
      return { key: `${RULES}.last_business_day`, params: { months: rule.months ?? 0, dayKind } };
    default:
      return { key: `${RULES}.${rule.kind}`, params: { count: rule.rules?.length ?? 0 } };
  }
}

/** The levels to tell the viewer about: unknown, or known only from what the Organization entered. */
export function coverageNotices(coverage: Readonly<Record<CoverageLevel, CoverageStatus>>): { level: CoverageLevel; status: 'unknown' | 'organization' }[] {
  return COVERAGE_LEVELS.flatMap((level) => {
    const status = coverage[level];
    return status === 'unknown' || status === 'organization' ? [{ level, status }] : [];
  });
}

/** The holidays in date order, with a weekday number (1 Monday … 7 Sunday) for the table. */
export function holidayRows(holidays: readonly Holiday[]): (Holiday & { weekday: number })[] {
  return [...holidays]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(holiday => ({ ...holiday, weekday: weekdayOf(holiday.date) }));
}

/** ISO weekday of a `YYYY-MM-DD` date, on the UTC scale so the day never shifts. */
export function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

// ---------------------------------------------------------------------------------------------
// The add-day form

export interface DayFormState {
  date: string;
  kind: OrganizationDayKind;
  label: string;
  source: string;
}

/** A blank form on `date`, else on 1 January of `year`. */
export function dayFormState(year: number, date?: string | null): DayFormState {
  return { date: date ?? `${year}-01-01`, kind: 'public_holiday', label: '', source: '' };
}

export const dayFormSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(['public_holiday', 'employer_observed']),
  label: z.string().trim().min(1).max(200),
  source: z.string().trim().max(300),
});

/** The route input for a day on the selected Establishment, else on the Legal Entity. */
export function dayFormInput(state: DayFormState, on: { legalEntityId: string; establishmentId: string | null }) {
  return {
    legalEntityId: on.establishmentId ? null : on.legalEntityId,
    establishmentId: on.establishmentId,
    date: state.date,
    kind: state.kind,
    label: state.label.trim(),
    source: state.source.trim() || null,
  };
}
