/**
 * The shape of the `br` pack's payroll deadline dataset (`payroll.payment-deadlines`) and how one
 * entry becomes a rule the calendar kernel evaluates. Pure.
 *
 * Each entry is the payment deadline of a Run Kind: an anchor the run supplies (the last day of
 * the Pay Period, the first day of the 13th's year, the first day of the vacation, the end of the
 * contract) and a rule in the calendar's terms (`relative` or `day_of_month`). Where the sources do
 * not settle a part of the rule (whether a deadline on a non-business day moves, and which way),
 * the part is `null`, named in `unconfirmed`, and the entry carries its needs-validation ids; such
 * an entry answers `unconfirmed` instead of a rule, so no date is computed from a guess.
 */

export type DeadlineDayKind = 'labour' | 'banking';
export type DeadlineShift = 'none' | 'earlier' | 'later';
export type DeadlinePart = 'dayKind' | 'shift';

/** What a run supplies as the anchor of its deadline. */
export type DeadlineAnchor = 'period_end' | 'year_start' | 'vacation_start' | 'contract_end';

/** Calendar or business days after or before the anchor. */
export type RelativeDeadline = {
  readonly kind: 'relative';
  readonly amount: number;
  readonly unit: 'calendar_days' | 'business_days';
  readonly direction: 'after' | 'before';
  readonly dayKind: DeadlineDayKind | null;
  readonly shift: DeadlineShift | null;
};

/** A day of a month counted from the anchor's month (from `year_start`, 1 January, November is 10). */
export type DayOfMonthDeadline = {
  readonly kind: 'day_of_month';
  readonly day: number;
  readonly months: number;
  readonly dayKind: DeadlineDayKind | null;
  readonly shift: DeadlineShift | null;
};

/** A rule as the dataset writes it: the calendar kernel's rule, with the parts not settled `null`. */
export type PaymentDeadlineRule = RelativeDeadline | DayOfMonthDeadline;

export type PaymentDeadline = {
  /** The Run Kind whose payment the deadline bounds. */
  readonly runKind: string;
  readonly anchor: DeadlineAnchor;
  readonly rule: PaymentDeadlineRule;
  /** The legal act the entry comes from. */
  readonly source: string;
  /** The parts of the rule the sources do not settle, left `null` in `rule`. */
  readonly unconfirmed: readonly DeadlinePart[];
  /** The ids of the pack's needs-validation list that bear on the entry. */
  readonly needsValidation: readonly string[];
};

export type PaymentDeadlinesContent = {
  readonly deadlines: readonly PaymentDeadline[];
};

/** The calendar kernel's `relative` rule. */
export interface CalendarRelativeRule {
  readonly kind: 'relative';
  readonly amount: number;
  readonly unit: 'calendar_days' | 'business_days';
  readonly direction: 'after' | 'before';
  readonly dayKind?: DeadlineDayKind;
  readonly shift?: DeadlineShift;
}

/** The calendar kernel's `day_of_month` rule. */
export interface CalendarDayOfMonthRule {
  readonly kind: 'day_of_month';
  readonly day: number;
  readonly months: number;
  readonly dayKind: DeadlineDayKind;
  readonly shift: DeadlineShift;
}

/** A rule the calendar kernel's `deadline` accepts as it is. */
export type CalendarDeadlineRule = CalendarRelativeRule | CalendarDayOfMonthRule;

interface ReadingBase {
  readonly anchor: DeadlineAnchor;
  readonly source: string;
  readonly needsValidation: readonly string[];
}

export type PaymentDeadlineReading
  = | (ReadingBase & { readonly status: 'found'; readonly rule: CalendarDeadlineRule })
    | (ReadingBase & { readonly status: 'unconfirmed'; readonly missing: readonly DeadlinePart[] })
    | { readonly status: 'none' };

const PARTS: readonly DeadlinePart[] = ['dayKind', 'shift'];

/** The parts of a rule left `null`. A business-day rule needs its day kind; a calendar-day one needs a day kind only to shift. */
function missingParts(rule: PaymentDeadlineRule): DeadlinePart[] {
  if (rule.kind === 'relative' && rule.unit === 'calendar_days' && rule.shift === 'none') return [];
  return PARTS.filter(part => rule[part] === null);
}

/**
 * The payment deadline of a Run Kind: the rule to evaluate from the anchor, `unconfirmed` with the
 * parts the sources leave open, or `none` when the dataset sets no statutory deadline for the kind.
 */
export function paymentDeadline(content: PaymentDeadlinesContent, runKind: string): PaymentDeadlineReading {
  const entry = content.deadlines.find(candidate => candidate.runKind === runKind);
  if (!entry) return { status: 'none' };
  const { anchor, rule, source, needsValidation } = entry;
  const base = { anchor, source, needsValidation };
  const missing = missingParts(rule);
  if (missing.length > 0) return { ...base, status: 'unconfirmed', missing };
  const { shift, dayKind } = rule;
  // Unreachable once `missingParts` is empty; the checks narrow the types.
  if (shift === null) throw new Error(`payroll.payment-deadlines ${runKind}: the shift is open`);
  if (rule.kind === 'day_of_month') {
    if (dayKind === null) throw new Error(`payroll.payment-deadlines ${runKind}: the day kind is open`);
    return { ...base, status: 'found', rule: { kind: 'day_of_month', day: rule.day, months: rule.months, dayKind, shift } };
  }
  const relative: CalendarRelativeRule = {
    kind: 'relative',
    amount: rule.amount,
    unit: rule.unit,
    direction: rule.direction,
    shift,
    ...(dayKind === null ? {} : { dayKind }),
  };
  return { ...base, status: 'found', rule: relative };
}

/**
 * What is wrong with a version's entries: a Run Kind listed twice, an `unconfirmed` list that does
 * not name exactly the parts left `null`, an open part without a needs-validation id, no source.
 */
export function checkPaymentDeadlines(content: PaymentDeadlinesContent): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of content.deadlines) {
    if (seen.has(entry.runKind)) problems.push(`${entry.runKind}: listed twice`);
    seen.add(entry.runKind);
    const nulls = PARTS.filter(part => entry.rule[part] === null);
    if (nulls.join() !== PARTS.filter(part => entry.unconfirmed.includes(part)).join()) problems.push(`${entry.runKind}: unconfirmed must name exactly the parts left null`);
    if (nulls.length > 0 && entry.needsValidation.length === 0) problems.push(`${entry.runKind}: an open part needs a needs-validation id`);
    if (!entry.source) problems.push(`${entry.runKind}: no source`);
  }
  return problems;
}
