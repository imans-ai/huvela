/**
 * The pure arithmetic of the calendar: whether a day is a business day of a day kind, adding
 * business days, and deadlines from a rule and an anchor, each with the days it passed over and
 * why.
 *
 * It reads a calendar one year at a time through a `YearSource`. A year the source has not loaded
 * throws `YearNotLoaded`, so the caller loads it and evaluates again; a year past the datasets'
 * coverage stops the evaluation with the typed stale result. Nothing here reads a clock: "today" is
 * always the caller's anchor.
 */
import type { DatasetPin } from '../../country';
import { HuvelaError } from '../../errors';
import { type DayOfWeek, LocalDate } from '../../time';
import type { DayKindDefinition } from '../ports';
import type { DayKind, HolidayScope } from './kinds';

/** A holiday of a calendar: from the pack's dataset or one of the Organization's days. */
export interface Holiday {
  readonly date: LocalDate;
  readonly scope: HolidayScope;
  readonly origin: 'pack' | 'organization';
  /** A pack holiday's name is copy; an Organization day's is the label its author typed. */
  readonly name: { readonly key: string } | { readonly text: string };
  /** The legal source, when known. */
  readonly source: string | null;
  /** What could not be confirmed about a pack holiday, else `null`. */
  readonly unconfirmed: string | null;
  /** The Organization's row, for an Organization day. */
  readonly day: { readonly id: string; readonly version: number } | null;
}

/**
 * How completely a year's public holidays are known at one level: shipped by the pack, entered by
 * the Organization (the pack ships none there, so only what was entered is known), unknown, or not
 * applicable (a Legal Entity's calendar has no municipality).
 */
export type CoverageStatus = 'pack' | 'organization' | 'unknown' | 'not_applicable';
export const COVERAGE_LEVELS = ['national', 'subdivision', 'municipal'] as const;
export type CoverageLevel = (typeof COVERAGE_LEVELS)[number];
export type YearCoverage = Readonly<Record<CoverageLevel, CoverageStatus>>;

/** The dataset whose coverage ended before the date asked about. */
export interface StaleCoverage {
  readonly key: string;
  readonly pack: string;
  readonly release: string;
  readonly coverageUntil: LocalDate;
}

export interface KnownYear {
  readonly status: 'known';
  readonly year: number;
  readonly dayKinds: Readonly<Record<DayKind, DayKindDefinition>>;
  readonly holidays: readonly Holiday[];
  readonly coverage: YearCoverage;
  readonly pins: readonly DatasetPin[];
}

export type CalendarYear
  = | KnownYear
    | { readonly status: 'stale'; readonly year: number; readonly stale: StaleCoverage };

/** A calendar's years; `undefined` for a year not loaded yet. */
export type YearSource = (year: number) => CalendarYear | undefined;

/** Thrown when an evaluation needs a year the source has not loaded; load it and evaluate again. */
export class YearNotLoaded extends Error {
  readonly year: number;

  constructor(year: number) {
    super(`calendar year ${year} is not loaded`);
    this.year = year;
  }
}

class StaleYear extends Error {
  readonly stale: StaleCoverage;

  constructor(stale: StaleCoverage) {
    super(`calendar dataset ${stale.key} is covered until ${stale.coverageUntil}`);
    this.stale = stale;
  }
}

/** Why a day is not a business day of a kind. */
export type DayReason
  = | { readonly kind: 'rest_day'; readonly dayOfWeek: DayOfWeek }
    | { readonly kind: 'holiday'; readonly holiday: Holiday };

export interface DayFacts {
  readonly date: LocalDate;
  readonly business: boolean;
  /** Empty for a business day. */
  readonly reasons: readonly DayReason[];
  /** Holidays on the day that do not close it for this kind (a bank holiday on a labour day). */
  readonly holidays: readonly Holiday[];
}

/** The longest walk a rule may take, so a day kind with no business day cannot loop for ever. */
const MAX_DAYS = 3660;

function refuse(rule: string, params: Record<string, string> = {}): HuvelaError {
  return new HuvelaError('invalid_input', { i18nKey: `huvela.calendar.errors.${rule}`, params, message: `calendar: ${rule}` });
}

/** Reads days of a calendar and remembers the years it used. */
export class CalendarReader {
  private readonly source: YearSource;
  private readonly used = new Map<number, KnownYear>();
  private readonly byDate = new Map<number, Map<LocalDate, Holiday[]>>();

  constructor(source: YearSource) {
    this.source = source;
  }

  /** The years read so far, oldest first. */
  get years(): readonly KnownYear[] {
    return [...this.used.values()].sort((a, b) => a.year - b.year);
  }

  year(year: number): KnownYear {
    const known = this.used.get(year);
    if (known) return known;
    const entry = this.source(year);
    if (!entry) throw new YearNotLoaded(year);
    if (entry.status === 'stale') throw new StaleYear(entry.stale);
    this.used.set(year, entry);
    const index = new Map<LocalDate, Holiday[]>();
    for (const holiday of entry.holidays) index.set(holiday.date, [...(index.get(holiday.date) ?? []), holiday]);
    this.byDate.set(year, index);
    return entry;
  }

  day(date: LocalDate, kind: DayKind): DayFacts {
    const { year } = LocalDate.parts(date);
    const definition = this.year(year).dayKinds[kind];
    if (!definition) throw refuse('unknown_day_kind', { dayKind: kind });
    const dayOfWeek = LocalDate.dayOfWeek(date);
    const reasons: DayReason[] = [];
    if (definition.restDays.includes(dayOfWeek)) reasons.push({ kind: 'rest_day', dayOfWeek });
    const holidays = this.byDate.get(year)?.get(date) ?? [];
    for (const holiday of holidays) {
      if (definition.closedBy.includes(holiday.scope)) reasons.push({ kind: 'holiday', holiday });
    }
    return { date, business: reasons.length === 0, reasons, holidays: holidays.filter(holiday => !definition.closedBy.includes(holiday.scope)) };
  }
}

export type Evaluation<T>
  = | { readonly status: 'found'; readonly value: T; readonly years: readonly KnownYear[] }
    | ({ readonly status: 'stale_dataset' } & StaleCoverage);

/**
 * Runs a reading of a calendar. Past the datasets' coverage it answers `stale_dataset`; a year not
 * loaded throws `YearNotLoaded` for the caller to load.
 */
export function evaluate<T>(source: YearSource, read: (reader: CalendarReader) => T): Evaluation<T> {
  const reader = new CalendarReader(source);
  try {
    const value = read(reader);
    return { status: 'found', value, years: reader.years };
  }
  catch (error) {
    if (error instanceof StaleYear) return { status: 'stale_dataset', ...error.stale };
    throw error;
  }
}

/** A walk from one day to the next business day in a direction, with the days passed over. */
function shiftToBusinessDay(reader: CalendarReader, from: LocalDate, step: 1 | -1, kind: DayKind): { date: LocalDate; skipped: DayFacts[] } {
  const skipped: DayFacts[] = [];
  let date = from;
  for (let walked = 0; walked <= MAX_DAYS; walked += 1) {
    const facts = reader.day(date, kind);
    if (facts.business) return { date, skipped };
    skipped.push(facts);
    date = LocalDate.addDays(date, step);
  }
  throw refuse('no_business_day', { dayKind: kind });
}

/**
 * Adds business days of a kind: `days` after (or, negative, before) `from`, not counting `from`
 * itself. Zero gives `from` when it is a business day, else the next one.
 */
export function addBusinessDays(reader: CalendarReader, from: LocalDate, days: number, kind: DayKind): { date: LocalDate; skipped: DayFacts[] } {
  if (!Number.isInteger(days)) throw refuse('whole_days');
  if (days === 0) return shiftToBusinessDay(reader, from, 1, kind);
  const step = days > 0 ? 1 : -1;
  const skipped: DayFacts[] = [];
  let date = from;
  let counted = 0;
  for (let walked = 0; walked <= MAX_DAYS; walked += 1) {
    date = LocalDate.addDays(date, step);
    const facts = reader.day(date, kind);
    if (!facts.business) {
      skipped.push(facts);
      continue;
    }
    counted += 1;
    if (counted === Math.abs(days)) return { date, skipped };
  }
  throw refuse('no_business_day', { dayKind: kind });
}

// ---------------------------------------------------------------------------------------------
// Deadline rules

/** What to do when a rule lands on a day that is not a business day. */
export const SHIFTS = ['none', 'earlier', 'later'] as const;
export type Shift = (typeof SHIFTS)[number];

/**
 * A deadline rule. Months count from the anchor's month (`0` the same month, `1` the next).
 *
 * - `relative`: a number of calendar or business days after or before the anchor; calendar days
 *   may be shifted to a business day.
 * - `day_of_month`: a fixed day (clamped to the month's last day), shifted when it is not a
 *   business day (the FGTS due day is the 20th, earlier when not a banking day).
 * - `last_business_day`: of a month.
 * - `earliest_of`, `latest_of`: whichever of several rules comes first or last.
 */
export interface RelativeRule {
  readonly kind: 'relative';
  readonly amount: number;
  readonly unit: 'calendar_days' | 'business_days';
  readonly direction: 'after' | 'before';
  /** Required for business days, and for calendar days shifted to a business day. */
  readonly dayKind?: DayKind;
  /** Calendar days only; `none` by default. */
  readonly shift?: Shift;
}

export interface DayOfMonthRule {
  readonly kind: 'day_of_month';
  readonly day: number;
  readonly months: number;
  readonly dayKind: DayKind;
  readonly shift: Shift;
}

export interface LastBusinessDayRule {
  readonly kind: 'last_business_day';
  readonly months: number;
  readonly dayKind: DayKind;
}

export interface CombinedRule {
  readonly kind: 'earliest_of' | 'latest_of';
  readonly rules: readonly DeadlineRule[];
}

export type DeadlineRule
  = | RelativeRule
    | DayOfMonthRule
    | LastBusinessDayRule
    | CombinedRule;

/**
 * How a rule reached its date: where it landed before any day was passed over (`start`: the anchor
 * plus calendar days, the nominal day of the month, the month's last day, or the anchor for
 * business days), the days passed over with their reasons, and, for `earliest_of` and `latest_of`,
 * each candidate and the one chosen.
 */
export interface DeadlineStep {
  readonly rule: DeadlineRule;
  readonly anchor: LocalDate;
  readonly start: LocalDate;
  readonly date: LocalDate;
  readonly skipped: readonly DayFacts[];
  readonly candidates: readonly DeadlineStep[];
  readonly chosen: number | null;
}

const isWhole = (value: number, min: number, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && value >= min && value <= max;

/** Refuses a rule that cannot be evaluated, naming what is wrong. */
export function checkRule(rule: DeadlineRule): void {
  switch (rule.kind) {
    case 'relative':
      if (!isWhole(rule.amount, 0, MAX_DAYS)) throw refuse('rule_amount');
      if (rule.unit === 'business_days' && !rule.dayKind) throw refuse('rule_day_kind');
      if (rule.unit === 'calendar_days' && (rule.shift ?? 'none') !== 'none' && !rule.dayKind) throw refuse('rule_day_kind');
      return;
    case 'day_of_month':
      if (!isWhole(rule.day, 1, 31)) throw refuse('rule_day');
      if (!isWhole(rule.months, -120, 120)) throw refuse('rule_months');
      return;
    case 'last_business_day':
      if (!isWhole(rule.months, -120, 120)) throw refuse('rule_months');
      return;
    case 'earliest_of':
    case 'latest_of':
      if (rule.rules.length === 0) throw refuse('rule_empty');
      rule.rules.forEach(checkRule);
  }
}

function step(rule: DeadlineRule, anchor: LocalDate, start: LocalDate, date: LocalDate, skipped: readonly DayFacts[] = []): DeadlineStep {
  return { rule, anchor, start, date, skipped, candidates: [], chosen: null };
}

function shifted(reader: CalendarReader, rule: DeadlineRule, anchor: LocalDate, start: LocalDate, shift: Shift, kind: DayKind | undefined): DeadlineStep {
  if (shift === 'none' || !kind) return step(rule, anchor, start, start);
  const moved = shiftToBusinessDay(reader, start, shift === 'later' ? 1 : -1, kind);
  return step(rule, anchor, start, moved.date, moved.skipped);
}

/** The month `months` after the anchor's, as its first day. */
const monthOf = (anchor: LocalDate, months: number) => LocalDate.addMonths(LocalDate.startOfMonth(anchor), months);

/** Evaluates a deadline rule from an anchor (the rule is checked first). */
export function deadline(reader: CalendarReader, rule: DeadlineRule, anchor: LocalDate): DeadlineStep {
  checkRule(rule);
  return evaluateRule(reader, rule, anchor);
}

function evaluateRule(reader: CalendarReader, rule: DeadlineRule, anchor: LocalDate): DeadlineStep {
  switch (rule.kind) {
    case 'relative': {
      const sign = rule.direction === 'after' ? 1 : -1;
      if (rule.unit === 'business_days') {
        const moved = addBusinessDays(reader, anchor, sign * rule.amount, rule.dayKind!);
        return step(rule, anchor, anchor, moved.date, moved.skipped);
      }
      return shifted(reader, rule, anchor, LocalDate.addDays(anchor, sign * rule.amount), rule.shift ?? 'none', rule.dayKind);
    }
    case 'day_of_month': {
      const month = monthOf(anchor, rule.months);
      const last = LocalDate.parts(LocalDate.endOfMonth(month)).day;
      const nominal = LocalDate.addDays(month, Math.min(rule.day, last) - 1);
      return shifted(reader, rule, anchor, nominal, rule.shift, rule.dayKind);
    }
    case 'last_business_day': {
      const end = LocalDate.endOfMonth(monthOf(anchor, rule.months));
      const moved = shiftToBusinessDay(reader, end, -1, rule.dayKind);
      return step(rule, anchor, end, moved.date, moved.skipped);
    }
    case 'earliest_of':
    case 'latest_of': {
      const candidates = rule.rules.map(inner => evaluateRule(reader, inner, anchor));
      const earliest = rule.kind === 'earliest_of';
      let chosen = 0;
      candidates.forEach((candidate, index) => {
        const best = candidates[chosen]!.date;
        if (earliest ? candidate.date < best : candidate.date > best) chosen = index;
      });
      const winner = candidates[chosen]!;
      return { rule, anchor, start: winner.start, date: winner.date, skipped: [], candidates, chosen };
    }
  }
}

/** Every Organization day a deadline passed over, by id, so a calculation can record them. */
export function organizationDaysIn(stepTaken: DeadlineStep): string[] {
  const ids = new Set<string>();
  const visit = (current: DeadlineStep) => {
    for (const facts of current.skipped) {
      for (const reason of facts.reasons) {
        if (reason.kind === 'holiday' && reason.holiday.day) ids.add(reason.holiday.day.id);
      }
    }
    current.candidates.forEach(visit);
  };
  visit(stepTaken);
  return [...ids];
}

/** The levels whose holidays are unknown in the years read: what a deadline must warn about. */
export function coverageWarnings(years: readonly KnownYear[]): { year: number; level: CoverageLevel }[] {
  return years.flatMap(year => COVERAGE_LEVELS.filter(level => year.coverage[level] === 'unknown').map(level => ({ year: year.year, level })));
}

/** The dataset versions the years read used, each once. */
export function pinsOf(years: readonly KnownYear[]): DatasetPin[] {
  const seen = new Map<string, DatasetPin>();
  for (const year of years) {
    for (const pin of year.pins) seen.set(`${pin.pack}:${pin.key}:${pin.version}`, pin);
  }
  return [...seen.values()];
}
