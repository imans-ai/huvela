/**
 * Time bucketing of the analytics engine: a requested period cut into the buckets of a granularity,
 * the reference date of a stock in each bucket, and the period a comparison reads. The month is the
 * base period; quarters and years are calendar quarters and years; `total` is the whole period as
 * one bucket. A bucket is clipped to the requested period, so a period that starts mid-month has a
 * short first bucket and its exposure counts only those days.
 */
import { LocalDate } from '../../time';

/** How a period is cut. ISO weeks and the fiscal year arrive with the time Metrics. */
export const GRANULARITIES = ['month', 'quarter', 'year', 'total'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** A closed interval of local dates, both ends included. */
export interface Period {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** One bucket of a period: its key (`2026-03`, `2026-Q1`, `2026`, `total`) and its days. */
export interface Bucket extends Period {
  readonly key: string;
  /** The calendar days of the bucket, the denominator of an average over exposure. */
  readonly days: number;
}

/** What a comparison reads beside the requested period. */
export type Comparison
  = | 'previous_period'
    | 'same_period_last_year';

const pad = (value: number) => String(value).padStart(2, '0');

/** The number of days of a period, both ends included. */
export const daysOf = (period: Period): number => LocalDate.daysBetween(period.from, period.to) + 1;

/** Whether `date` falls in `period`. */
export const contains = (period: Period, date: LocalDate): boolean => period.from <= date && date <= period.to;

/** The overlap of two periods, or `null` when they do not meet. */
export function overlap(a: Period, b: Period): Period | null {
  const from = LocalDate.max(a.from, b.from);
  const to = LocalDate.min(a.to, b.to);
  return from <= to ? { from, to } : null;
}

/** Refuses a period that ends before it starts. */
export function checkPeriod(period: Period): void {
  if (period.to < period.from) throw new RangeError(`A period ends on or after its start, not ${period.from} to ${period.to}`);
}

function startOfBucket(date: LocalDate, granularity: Exclude<Granularity, 'total'>): LocalDate {
  const { year, month } = LocalDate.parts(date);
  if (granularity === 'month') return LocalDate.of(year, month, 1);
  if (granularity === 'quarter') return LocalDate.of(year, Math.floor((month - 1) / 3) * 3 + 1, 1);
  return LocalDate.of(year, 1, 1);
}

function keyOf(start: LocalDate, granularity: Exclude<Granularity, 'total'>): string {
  const { year, month } = LocalDate.parts(start);
  if (granularity === 'month') return `${year}-${pad(month)}`;
  if (granularity === 'quarter') return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
  return String(year);
}

const STEP_MONTHS = { month: 1, quarter: 3, year: 12 } as const;

/** The buckets of a period at a granularity, in order, each clipped to the period. */
export function bucketsOf(period: Period, granularity: Granularity): Bucket[] {
  checkPeriod(period);
  if (granularity === 'total') return [{ key: 'total', from: period.from, to: period.to, days: daysOf(period) }];
  const buckets: Bucket[] = [];
  let start = startOfBucket(period.from, granularity);
  while (start <= period.to) {
    const next = LocalDate.addMonths(start, STEP_MONTHS[granularity]);
    const clipped = { from: LocalDate.max(start, period.from), to: LocalDate.min(LocalDate.addDays(next, -1), period.to) };
    buckets.push({ key: keyOf(start, granularity), ...clipped, days: daysOf(clipped) });
    start = next;
  }
  return buckets;
}

/** The bucket a date falls in, or `null` outside the period. */
export function bucketOf(buckets: readonly Bucket[], date: LocalDate): Bucket | null {
  return buckets.find(bucket => contains(bucket, date)) ?? null;
}

/** The bucket a whole period falls in; `null` when it spans two buckets (the source is coarser). */
export function bucketHolding(buckets: readonly Bucket[], period: Period): Bucket | null {
  const bucket = bucketOf(buckets, period.from);
  return bucket && period.to <= bucket.to ? bucket : null;
}

/** The reference date of a stock in a bucket: its last day. */
export const referenceDate = (bucket: Bucket): LocalDate => bucket.to;

const isMonthAligned = (period: Period) => period.from === LocalDate.startOfMonth(period.from) && period.to === LocalDate.endOfMonth(period.to);

/**
 * The period a comparison reads: the same number of whole months just before (or of days, when the
 * period is not made of whole months), or the same dates a year earlier.
 */
export function comparedPeriod(period: Period, comparison: Comparison): Period {
  checkPeriod(period);
  if (comparison === 'same_period_last_year') {
    const to = isMonthAligned(period) ? LocalDate.endOfMonth(LocalDate.addYears(period.to, -1)) : LocalDate.addYears(period.to, -1);
    return { from: LocalDate.addYears(period.from, -1), to };
  }
  if (isMonthAligned(period)) {
    const { year: fromYear, month: fromMonth } = LocalDate.parts(period.from);
    const { year: toYear, month: toMonth } = LocalDate.parts(period.to);
    const months = (toYear - fromYear) * 12 + (toMonth - fromMonth) + 1;
    const from = LocalDate.addMonths(period.from, -months);
    return { from, to: LocalDate.addDays(period.from, -1) };
  }
  const days = daysOf(period);
  return { from: LocalDate.addDays(period.from, -days), to: LocalDate.addDays(period.from, -1) };
}
