/**
 * Recurring Pay Elements as pure rules (ADR 0051). No I/O: the group's commands, its fact group and
 * its reads call these with what they read.
 *
 * - A Recurring Pay Element is one record (relationship, Pay Element, origin, the Deduction
 *   Authorisation of a deduction) whose terms live on its own Timeline: the Calculation Kind and its
 *   operands, and whether it is active. Ending it writes a row with `active: false`.
 * - Terms are stored without what is read at valuation: a `rate_of_base` keeps the rate and is
 *   valued on the relationship's base pay of the date (a monthly amount; any other Pay Unit is not
 *   valued); a `table_lookup` keeps the Rule Parameter it reads and is valued with the value the
 *   parameter resolves to on the date, with its pin.
 * - The fact group `pay.recurring` carries the whole set of contractual elements after a Movement
 *   (absolute values, never deltas); `planWrites` turns that set and the one in force into the rows
 *   to write: started, changed and ended elements.
 *
 * Nothing here computes a tax, a charge, a net figure or an estimate of one (ADR 0050).
 */
import { type CalculationKind, type CalculationOperands, type Derivation, valueInputLine } from '../../elements/domain/elements';

/** Where a recurring line comes from: a Movement for contractual earnings, else the decision a command executes. */
export const RECURRING_ORIGINS = ['movement', 'manual', 'enrolment', 'collective_clause', 'court_order', 'government_instruction'] as const;
export type RecurringOrigin = (typeof RECURRING_ORIGINS)[number];

/** The origins a `pay` command records (every one but `movement`). */
export const COMMAND_ORIGINS = ['manual', 'enrolment', 'collective_clause', 'court_order', 'government_instruction'] as const;
export type CommandOrigin = (typeof COMMAND_ORIGINS)[number];

/** The terms of a line as stored: the Calculation Kind and what is not read at valuation. */
export type RecurringTerms
  = | { readonly kind: 'fixed_amount'; readonly amount: string }
    | { readonly kind: 'rate_of_base'; readonly rate: string }
    | { readonly kind: 'quantity_times_unit'; readonly quantity: string; readonly unitValue: string }
    | { readonly kind: 'table_lookup'; readonly parameter: string };

/** An issue of proposed terms: the field and the copy key. */
export interface TermsIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
}

const KEY = 'huvela.pay.recurring.errors';
const DECIMAL = /^\d{1,12}(?:\.\d{1,6})?$/;
const PARAMETER = /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_]*)+$/;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().replace(',', '.') : typeof value === 'number' ? String(value) : '');

/**
 * Shapes proposed terms against the Calculation Kinds the Pay Element allows: a positive decimal
 * amount, rate, quantity or unit value (a rate is a fraction, `0.30` for 30 %, at most 1), or a
 * Rule Parameter's key. `prefix` names the field path a form marks.
 */
export function shapeTerms(input: { proposed: unknown; allowed: readonly CalculationKind[]; prefix?: readonly string[] }): { terms: RecurringTerms | null; issues: TermsIssue[] } {
  const prefix = input.prefix ?? [];
  const raw = input.proposed && typeof input.proposed === 'object' ? input.proposed as Record<string, unknown> : {};
  const kind = raw.kind;
  const issue = (field: string, rule: string): TermsIssue => ({ field: [...prefix, field], labelKey: `${KEY}.${rule}` });
  if (typeof kind !== 'string' || !(['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup'] as const).includes(kind as CalculationKind)) {
    return { terms: null, issues: [issue('kind', 'calculation_kind')] };
  }
  if (!input.allowed.includes(kind as CalculationKind)) return { terms: null, issues: [issue('kind', 'calculation_not_allowed')] };
  const positive = (field: string): string | null => {
    const value = text(raw[field]);
    return DECIMAL.test(value) && Number(value) > 0 ? value : null;
  };
  switch (kind) {
    case 'fixed_amount': {
      const amount = positive('amount');
      return amount ? { terms: { kind, amount }, issues: [] } : { terms: null, issues: [issue('amount', 'amount')] };
    }
    case 'rate_of_base': {
      const rate = positive('rate');
      return rate && Number(rate) <= 1 ? { terms: { kind, rate }, issues: [] } : { terms: null, issues: [issue('rate', 'rate')] };
    }
    case 'quantity_times_unit': {
      const quantity = positive('quantity');
      const unitValue = positive('unitValue');
      const issues = [...(quantity ? [] : [issue('quantity', 'quantity')]), ...(unitValue ? [] : [issue('unitValue', 'unit_value')])];
      return quantity && unitValue ? { terms: { kind, quantity, unitValue }, issues } : { terms: null, issues };
    }
    default: {
      const parameter = text(raw.parameter);
      return PARAMETER.test(parameter) ? { terms: { kind: 'table_lookup', parameter }, issues: [] } : { terms: null, issues: [issue('parameter', 'parameter')] };
    }
  }
}

/** Whether two terms say the same thing. */
export function sameTerms(a: RecurringTerms, b: RecurringTerms): boolean {
  return JSON.stringify(normalised(a)) === JSON.stringify(normalised(b));
}

function normalised(terms: RecurringTerms): RecurringTerms {
  const number = (value: string) => String(Number(value));
  switch (terms.kind) {
    case 'fixed_amount': return { kind: terms.kind, amount: number(terms.amount) };
    case 'rate_of_base': return { kind: terms.kind, rate: number(terms.rate) };
    case 'quantity_times_unit': return { kind: terms.kind, quantity: number(terms.quantity), unitValue: number(terms.unitValue) };
    default: return terms;
  }
}

/** What valuing a line reads on its date: base pay (a monthly amount, else not valued) and the resolved parameter. */
export interface ValuationInputs {
  readonly currency: string;
  /** The relationship's base pay on the date, with the row it came from; `null` when none is recorded. */
  readonly basePay: { readonly amount: string | null; readonly payUnit: string; readonly rowId: string } | null;
  /** The value the line's Rule Parameter resolved to, with the pin to keep; `null` when it did not resolve. */
  readonly parameter: { readonly value: string; readonly pin: string } | null;
}

/** A line valued on a date, or why it was not: the processor values it, or someone must look at it. */
export type Valuation
  = | { readonly state: 'valued'; readonly amount: string; readonly currency: string; readonly derivation: Derivation }
    | { readonly state: 'not_valued'; readonly reason: 'no_base_pay' | 'base_not_monthly' | 'parameter_unresolved' | 'refused' };

/**
 * Values one line's terms on a date with the closed Calculation Kinds: a proposed amount with its
 * derivation, rounded once to the cent, or `not_valued` with the reason. A `rate_of_base` is valued
 * only on a monthly base pay amount; a `table_lookup` only on a resolved parameter.
 */
export function valueTerms(terms: RecurringTerms, allowed: readonly CalculationKind[], inputs: ValuationInputs): Valuation {
  let operands: CalculationOperands;
  switch (terms.kind) {
    case 'fixed_amount':
      operands = { kind: 'fixed_amount', amount: terms.amount };
      break;
    case 'quantity_times_unit':
      operands = { kind: 'quantity_times_unit', quantity: terms.quantity, unitValue: terms.unitValue };
      break;
    case 'rate_of_base':
      if (!inputs.basePay || inputs.basePay.amount === null) return { state: 'not_valued', reason: 'no_base_pay' };
      if (inputs.basePay.payUnit !== 'monthly') return { state: 'not_valued', reason: 'base_not_monthly' };
      operands = { kind: 'rate_of_base', rate: terms.rate, base: inputs.basePay.amount, baseSource: 'base_pay', baseRef: inputs.basePay.rowId };
      break;
    default:
      if (!inputs.parameter) return { state: 'not_valued', reason: 'parameter_unresolved' };
      operands = { kind: 'table_lookup', value: inputs.parameter.value, pin: inputs.parameter.pin };
      break;
  }
  const result = valueInputLine({ allowed, operands, currency: inputs.currency });
  return result.ok
    ? { state: 'valued', amount: result.amount, currency: inputs.currency, derivation: result.derivation }
    : { state: 'not_valued', reason: 'refused' };
}

/** The share of base pay a line is, when that can be said (the function bonus of CLT art. 62, II). */
export function fractionOfBase(terms: RecurringTerms, valuation: Valuation, basePayAmount: string | null): string | null {
  if (terms.kind === 'rate_of_base') return terms.rate;
  if (valuation.state !== 'valued' || basePayAmount === null || Number(basePayAmount) <= 0) return null;
  return (Math.round((Number(valuation.amount) / Number(basePayAmount)) * 10_000) / 10_000).toFixed(4);
}

// ---------------------------------------------------------------------------------------------
// The fact group's set

/** One contractual element as the fact group `pay.recurring` carries it. */
export interface ContractualElement {
  readonly elementId: string;
  readonly terms: RecurringTerms;
}

/** What is in force for one contractual element: its record and its terms. */
export interface InForceElement extends ContractualElement {
  readonly recurringId: string;
}

/** The rows a Movement's set writes against what is in force. */
export interface PlannedWrites {
  readonly start: readonly ContractualElement[];
  readonly change: readonly InForceElement[];
  readonly end: readonly InForceElement[];
}

/** Compares the set a Movement carries with the set in force: what starts, changes and ends. */
export function planWrites(proposed: readonly ContractualElement[], current: readonly InForceElement[]): PlannedWrites {
  const byElement = new Map(current.map(item => [item.elementId, item]));
  const wanted = new Set(proposed.map(item => item.elementId));
  const start: ContractualElement[] = [];
  const change: InForceElement[] = [];
  for (const item of proposed) {
    const found = byElement.get(item.elementId);
    if (!found) start.push(item);
    else if (!sameTerms(found.terms, item.terms)) change.push({ ...item, recurringId: found.recurringId });
  }
  return { start, change, end: current.filter(item => !wanted.has(item.elementId)) };
}

/** A short, copy-free text of terms for the Movement preview (`450.00`, `30 %`, `2 × 15.00`, a parameter's key). */
export function termsText(terms: RecurringTerms | null, currency: string | null): string | null {
  if (!terms) return null;
  switch (terms.kind) {
    case 'fixed_amount': return currency ? `${terms.amount} ${currency}` : terms.amount;
    case 'rate_of_base': return `${(Math.round(Number(terms.rate) * 100_000) / 1000).toString()} %`;
    case 'quantity_times_unit': return `${terms.quantity} × ${terms.unitValue}`;
    default: return terms.parameter;
  }
}
