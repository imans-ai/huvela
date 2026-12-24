/**
 * The Brazil pack's reading of a readjustment clause (not
 * legal advice): the rows of a Collective Adjustment. Pure: the `pay` area reads the
 * clause, the population and base pay and calls it through the port `pay.adjustment`.
 *
 * For each relationship the agreement covers (a person's confirmed "applies"; anyone else is
 * `excluded`):
 *
 * 1. The base is the base pay in force the day before the effect date, or on the
 *    first day for someone hired on the data-base itself.
 * 2. The increase is the clause's rate of the base, the rate of its band when the rows name
 *    `salary_up_to` (the band whose largest salary is the smallest one at or above the base; a row
 *    with no band covers the rest), or its fixed amount; with both, the greater (the fixed amount is
 *    the least increase). Bands, fixed amounts and ceilings are monthly: a base in another unit is
 *    `needs_review`.
 * 3. Someone hired after the previous data-base gets the share the clause states for the month
 *    they were hired; with no such share the row is `needs_review`, never a guess
 *    (needs-validation: br.pay.readjustment-proportionality).
 * 4. The ceiling caps the increase.
 * 5. When the clause offsets earlier raises, the increases made since the previous data-base for a
 *    reason marked `compensable_at_data_base` are taken off the base the rate applies to and then
 *    off the increase, which never becomes negative (needs-validation: br.pay.readjustment-offsets).
 * 6. The increase is rounded half up to the cent and carried into every later row of base pay
 *    (a retroactive clause rebuilds each interval, never "today's salary times the rate"); a later
 *    compensable raise absorbs what it covers of it (needs-validation: br.pay.readjustment-retroactive).
 * 7. Someone whose relationship ended on or after the effect date gets the row with the leaver
 *    mark: a Period Impact and no Movement (needs-validation: br.pay.readjustment-leavers).
 */
import type {
  ExplanationLine, PlannedRow, PlanningSegment, PlanningSubject, ReadjustmentClause, RowOffset, RowSegment,
} from '../../../../areas/pay';
import type { Id } from '../../../../kernel/ids';
import { Money, Rate, roundingPolicy } from '../../../../kernel/quantities';
import { LocalDate } from '../../../../kernel/time';

const CENTS = roundingPolicy({ mode: 'half_up', scale: 2, point: 'row' });
const HUNDRED = Rate.parse('100');

type Entry = ReadjustmentClause['rate'];
interface Row {
  readonly qualifiers: Readonly<Record<string, string | number>>;
  readonly value: unknown;
}

const rowsOf = (entry: Entry): readonly Row[] | null =>
  entry !== null && typeof entry === 'object' && 'rows' in entry ? entry.rows : null;

const percent = (rate: Rate) => rate.times(HUNDRED).toDecimalString();

const isRateText = (value: unknown): value is string => typeof value === 'string';

/** The segment holding a date. */
const segmentOn = (segments: readonly PlanningSegment[], date: LocalDate) =>
  segments.find(segment => LocalDate.compare(segment.from, date) <= 0 && LocalDate.compare(date, segment.to) <= 0);

type Outcome
  = | { readonly ok: true; readonly value: Rate; readonly line: ExplanationLine }
    | { readonly ok: false; readonly reason: string };

/** The rate for a base: the plain rate, or the band's. */
function rateFor(entry: Entry, base: Money, monthly: boolean): Outcome | null {
  if (entry === null) return null;
  const rows = rowsOf(entry);
  if (rows === null) {
    if (!isRateText(entry)) return { ok: false, reason: 'rate_unreadable' };
    const rate = Rate.parse(entry);
    return { ok: true, value: rate, line: { key: 'rate', params: { rate: percent(rate) } } };
  }
  if (!monthly) return { ok: false, reason: 'band_needs_monthly' };
  const bounded = rows.filter(row => typeof row.qualifiers.salary_up_to === 'number')
    .map(row => ({ upTo: row.qualifiers.salary_up_to as number, value: row.value }))
    .sort((a, b) => a.upTo - b.upTo);
  const open = rows.filter(row => row.qualifiers.salary_up_to === undefined);
  if (open.length > 1 || new Set(bounded.map(row => row.upTo)).size !== bounded.length) return { ok: false, reason: 'bands_overlap' };
  const band = bounded.find(row => base.compare(Money.parse(String(row.upTo), base.currency.code)) <= 0);
  const top = open[0];
  const chosen = band ?? (top ? { upTo: null, value: top.value } : undefined);
  if (!chosen) return { ok: false, reason: 'no_band' };
  if (!isRateText(chosen.value)) return { ok: false, reason: 'rate_unreadable' };
  const rate = Rate.parse(chosen.value);
  return {
    ok: true,
    value: rate,
    line: chosen.upTo === null
      ? { key: 'band_above', params: { rate: percent(rate), above: String(bounded.at(-1)?.upTo ?? 0) } }
      : { key: 'band', params: { rate: percent(rate), upTo: String(chosen.upTo) } },
  };
}

/** The share for someone hired in a month: one share for every hire, or the month's row. */
function shareFor(entry: Entry, month: number): Outcome {
  if (entry === null) return { ok: false, reason: 'proportionality_missing' };
  const rows = rowsOf(entry);
  const value = rows === null ? entry : rows.filter(row => row.qualifiers.hire_month === month).map(row => row.value);
  if (Array.isArray(value)) {
    if (value.length !== 1) return { ok: false, reason: value.length === 0 ? 'proportionality_row_missing' : 'proportionality_overlap' };
    const [only] = value as unknown[];
    if (!isRateText(only)) return { ok: false, reason: 'rate_unreadable' };
    const share = Rate.parse(only);
    return { ok: true, value: share, line: { key: 'proportional', params: { share: percent(share), month: String(month) } } };
  }
  if (!isRateText(value)) return { ok: false, reason: 'rate_unreadable' };
  const share = Rate.parse(value);
  return { ok: true, value: share, line: { key: 'proportional', params: { share: percent(share), month: String(month) } } };
}

const money = (value: { amount: string; currency: string }) => Money.parse(value.amount, value.currency);
const max = (a: Money, b: Money) => (a.compare(b) >= 0 ? a : b);
const min = (a: Money, b: Money) => (a.compare(b) <= 0 ? a : b);
const text = (amount: Money) => amount.toDecimalString();

interface Base {
  readonly subject: PlanningSubject;
  readonly before: PlanningSegment | undefined;
}

function blank(subject: PlanningSubject, state: PlannedRow['state'], reason: string, before?: PlanningSegment, leaver = false): PlannedRow {
  return {
    relationshipId: subject.relationshipId,
    state,
    reason,
    oldAmount: before?.amount ?? null,
    proposedAmount: null,
    currency: before?.currency ?? null,
    payUnit: before?.payUnit ?? null,
    explanation: [],
    offsets: [],
    segments: [],
    leaver,
  };
}

/** The increases since the previous data-base that the clause offsets. */
function offsetsOf(segments: readonly PlanningSegment[], from: LocalDate, until: LocalDate): RowOffset[] {
  const out: RowOffset[] = [];
  const ordered = [...segments].sort((a, b) => LocalDate.compare(a.from, b.from));
  for (let index = 1; index < ordered.length; index += 1) {
    const current = ordered[index]!;
    const previous = ordered[index - 1]!;
    if (LocalDate.compare(current.from, from) <= 0 || LocalDate.compare(current.from, until) >= 0) continue;
    if (current.compensable !== true || current.amount === null || previous.amount === null || current.currency === null) continue;
    if (current.payUnit !== previous.payUnit || current.currency !== previous.currency) continue;
    const delta = Money.parse(current.amount, current.currency).minus(Money.parse(previous.amount, current.currency));
    if (delta.isPositive()) out.push({ from: current.from, amount: text(delta), rowId: current.rowId });
  }
  return out;
}

function planOne(clause: ReadjustmentClause, input: Base, effectDate: LocalDate): PlannedRow {
  const { subject, before } = input;
  const leaver = subject.end !== null && LocalDate.compare(subject.end, effectDate) >= 0;
  if (!subject.applies) return blank(subject, 'excluded', 'not_covered', before, leaver);
  if (!before) return blank(subject, 'needs_review', 'no_base_pay', before, leaver);
  if (before.amount === null || before.currency === null) return blank(subject, 'needs_review', 'no_amount', before, leaver);
  const currency = before.currency;
  const monthly = before.payUnit === 'monthly';
  const base = Money.parse(before.amount, currency);
  const explanation: ExplanationLine[] = [{ key: 'base', params: { amount: text(base), date: before.from } }];

  const offsets = clause.offsetsPriorRaises ? offsetsOf(subject.segments, clause.previousDataBase, effectDate) : [];
  const offsetTotal = Money.sum(offsets.map(offset => Money.parse(offset.amount, currency)), currency);
  const rateBase = base.minus(offsetTotal);

  const rate = rateFor(clause.rate, rateBase, monthly);
  if (rate && !rate.ok) return blank(subject, 'needs_review', rate.reason, before, leaver);
  let increase: Money | null = null;
  if (rate?.ok) {
    increase = rateBase.times(rate.value);
    explanation.push(rate.line);
  }
  if (clause.fixedAmount) {
    if (!monthly) return blank(subject, 'needs_review', 'fixed_needs_monthly', before, leaver);
    if (clause.fixedAmount.currency !== currency) return blank(subject, 'needs_review', 'currency_mismatch', before, leaver);
    const fixed = money(clause.fixedAmount);
    increase = increase === null ? fixed : max(increase, fixed);
    explanation.push({ key: rate?.ok ? 'fixed_minimum' : 'fixed', params: { amount: text(fixed) } });
  }
  if (increase === null) return blank(subject, 'needs_review', 'no_increase_term', before, leaver);

  if (LocalDate.compare(subject.start, clause.previousDataBase) > 0) {
    const share = shareFor(clause.proportionality, Number(subject.start.slice(5, 7)));
    if (!share.ok) return blank(subject, 'needs_review', share.reason, before, leaver);
    increase = increase.times(share.value);
    explanation.push(share.line);
  }
  if (clause.ceiling) {
    if (!monthly) return blank(subject, 'needs_review', 'ceiling_needs_monthly', before, leaver);
    if (clause.ceiling.currency !== currency) return blank(subject, 'needs_review', 'currency_mismatch', before, leaver);
    const ceiling = money(clause.ceiling);
    if (increase.compare(ceiling) > 0) explanation.push({ key: 'ceiling', params: { amount: text(ceiling) } });
    increase = min(increase, ceiling);
  }
  if (offsets.length > 0) {
    explanation.push({ key: 'offset', params: { amount: text(offsetTotal) } });
    increase = max(increase.minus(offsetTotal), Money.zero(currency));
  }
  let carried = increase.round(CENTS);
  explanation.push({ key: 'increase', params: { amount: text(carried) } });

  // The rebuild: the value in force on the effect date and every later interval carry the increase.
  const after = subject.segments
    .filter(segment => LocalDate.compare(segment.to, effectDate) >= 0)
    .sort((a, b) => LocalDate.compare(a.from, b.from));
  let previous = base;
  let proposed: Money | null = null;
  const segments: RowSegment[] = [];
  for (const segment of after) {
    if (segment.amount === null || segment.currency !== currency) return blank(subject, 'needs_review', 'no_amount', before, leaver);
    if (segment.payUnit !== before.payUnit) return blank(subject, 'needs_review', 'unit_changed', before, leaver);
    const amount = Money.parse(segment.amount, currency);
    if (segment.rowId !== before.rowId) {
      const delta = amount.minus(previous);
      if (clause.offsetsPriorRaises && segment.compensable === true && delta.isPositive()) {
        carried = max(carried.minus(delta), Money.zero(currency));
        explanation.push({ key: 'absorbed', params: { amount: text(delta), date: segment.from } });
      }
    }
    previous = amount;
    const rebuilt = amount.plus(carried);
    if (proposed === null) proposed = rebuilt;
    else segments.push({ from: segment.from, rowId: segment.rowId, oldAmount: text(amount), newAmount: text(rebuilt) });
  }
  if (proposed === null) proposed = base.plus(carried);
  if (leaver) explanation.push({ key: 'leaver', params: { date: subject.end! } });
  return {
    relationshipId: subject.relationshipId,
    state: 'resolved',
    reason: null,
    oldAmount: text(base),
    proposedAmount: text(proposed),
    currency,
    payUnit: before.payUnit,
    explanation,
    offsets,
    segments,
    leaver,
  };
}

/** The rows of a readjustment clause for a frozen population, in the population's order. */
export function planReadjustmentRows(clause: ReadjustmentClause, population: readonly PlanningSubject[], effectDate: LocalDate): PlannedRow[] {
  const seen = new Set<Id>();
  const out: PlannedRow[] = [];
  for (const subject of population) {
    if (seen.has(subject.relationshipId)) continue;
    seen.add(subject.relationshipId);
    const eve = LocalDate.addDays(effectDate, -1);
    const before = segmentOn(subject.segments, LocalDate.compare(subject.start, eve) > 0 ? subject.start : eve);
    out.push(planOne(clause, { subject, before }, effectDate));
  }
  return out;
}
