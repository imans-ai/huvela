/**
 * Pay Elements and the closed Calculation Kinds as pure rules. No I/O: the group's commands, the
 * `payroll` area's entries and the Input Mapping call these with what they read.
 *
 * - A Pay Element is Organization-wide: a code, names per data locale, its kind, the unit its inputs
 *   are given in, the Calculation Kinds it allows, whether it recurs, which channel changes a
 *   recurring line of it, and whether it counts as fixed pay (Reference Pay).
 * - Its classification is per Legal Entity and versioned from the first day of a Pay Period; the
 *   pack validates the classification's content (Brazil: nature, type, incidence codes).
 * - Huvela values an input line only when its base is one contractual fact or one fixed parameter,
 *   with one of four Calculation Kinds (`fixed_amount`, `rate_of_base`, `quantity_times_unit`,
 *   `table_lookup`); every valued line keeps its derivation. Nothing here computes gross-to-net, a
 *   tax, a charge, a net figure or an estimate of one (ADR 0050).
 */
import { Money, Rate, roundingPolicy } from '../../../../kernel/quantities';

export const ELEMENT_KINDS = ['earning', 'deduction', 'informative', 'employer_charge'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

export const INPUT_UNITS = ['amount', 'hours', 'days', 'units', 'rate'] as const;
export type InputUnit = (typeof INPUT_UNITS)[number];

export const CALCULATION_KINDS = ['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup'] as const;
export type CalculationKind = (typeof CALCULATION_KINDS)[number];

export const RECURRENCES = ['recurring', 'one_off', 'both'] as const;
export type Recurrence = (typeof RECURRENCES)[number];

/** Who changes a recurring line of the element: a Movement (contractual) or a `pay` command (operational). */
export const CHANGE_CHANNELS = ['movement', 'command'] as const;
export type ChangeChannel = (typeof CHANGE_CHANNELS)[number];

export const CLASSIFICATION_STATES = ['proposed', 'approved', 'refused'] as const;
export type ClassificationState = (typeof CLASSIFICATION_STATES)[number];

/** Where an element came from: the Organization's own, or a starter set (core or a pack's). */
export const ELEMENT_SOURCES = ['organization', 'core_starter', 'pack_starter'] as const;
export type ElementSource = (typeof ELEMENT_SOURCES)[number];

/** The data locales an element's name may be written in. */
export const ELEMENT_LOCALES = ['pt-br', 'en', 'es', 'pt-pt'] as const;

const CODE = /^[a-z][a-z0-9_]{1,48}$/;
const DECIMAL = /^-?\d{1,12}(?:\.\d{1,6})?$/;
const KEY = 'huvela.pay.elements.errors';

/** An issue of a proposed element or operand: the field and the copy key. */
export interface ElementIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
}

/** A Pay Element as the commands shape it. */
export interface ElementShape {
  readonly code: string;
  readonly names: Readonly<Record<string, string>>;
  readonly kind: ElementKind;
  readonly inputUnit: InputUnit;
  readonly calculationKinds: readonly CalculationKind[];
  readonly recurrence: Recurrence;
  readonly changeChannel: ChangeChannel;
  readonly fixedPay: boolean;
}

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);

/** Checks a proposed element: a code, at least one name, values from the closed lists, coherent flags. */
export function checkElement(input: ElementShape): ElementIssue[] {
  const issues: ElementIssue[] = [];
  if (!CODE.test(input.code)) issues.push({ field: ['code'], labelKey: `${KEY}.code` });
  const names = Object.entries(input.names).filter(([, name]) => name.trim().length > 0);
  if (names.length === 0) issues.push({ field: ['names'], labelKey: `${KEY}.name_required` });
  if (names.some(([locale, name]) => !oneOf(ELEMENT_LOCALES, locale) || name.trim().length > 120)) issues.push({ field: ['names'], labelKey: `${KEY}.name` });
  if (!oneOf(ELEMENT_KINDS, input.kind)) issues.push({ field: ['kind'], labelKey: `${KEY}.kind` });
  if (!oneOf(INPUT_UNITS, input.inputUnit)) issues.push({ field: ['inputUnit'], labelKey: `${KEY}.input_unit` });
  if (!oneOf(RECURRENCES, input.recurrence)) issues.push({ field: ['recurrence'], labelKey: `${KEY}.recurrence` });
  if (!oneOf(CHANGE_CHANNELS, input.changeChannel)) issues.push({ field: ['changeChannel'], labelKey: `${KEY}.change_channel` });
  if (input.calculationKinds.some(kind => !oneOf(CALCULATION_KINDS, kind))) issues.push({ field: ['calculationKinds'], labelKey: `${KEY}.calculation_kinds` });
  if (input.fixedPay && input.kind !== 'earning') issues.push({ field: ['fixedPay'], labelKey: `${KEY}.fixed_pay_earning` });
  if (input.changeChannel === 'movement' && input.kind !== 'earning') issues.push({ field: ['changeChannel'], labelKey: `${KEY}.movement_earning` });
  return issues;
}

/** The element's name in a locale, falling back to Portuguese of Brazil, English, then any. */
export function nameIn(names: Readonly<Record<string, string>>, locale: string): string {
  return names[locale] ?? names['pt-br'] ?? names.en ?? Object.values(names)[0] ?? '';
}

// ---------------------------------------------------------------------------------------------
// The four Calculation Kinds

/**
 * The operands of a valued line. Every amount is in the Legal Entity's currency; a quantity is a
 * decimal text; a rate is a fraction (`"0.30"` for 30 %).
 *
 * - `fixed_amount`: `{ amount }`.
 * - `rate_of_base`: `{ rate, base }`, where `base` is the relationship's base pay on the date (a
 *   monthly amount) or a statutory money parameter the pack names, given by the caller with its
 *   source; the caller never passes another line's amount.
 * - `quantity_times_unit`: `{ quantity, unitValue }`.
 * - `table_lookup`: `{ value }`, a value resolved from a Rule Parameter or a plan's cost table,
 *   with the pin that resolved it.
 */
export type CalculationOperands
  = | { readonly kind: 'fixed_amount'; readonly amount: string }
    | { readonly kind: 'rate_of_base'; readonly rate: string; readonly base: string; readonly baseSource: 'base_pay' | 'statutory_parameter'; readonly baseRef: string }
    | { readonly kind: 'quantity_times_unit'; readonly quantity: string; readonly unitValue: string }
    | { readonly kind: 'table_lookup'; readonly value: string; readonly pin: string };

/** How a line's amount came to be: typed in, or computed with its kind, operands and pins. */
export type Derivation
  = | { readonly kind: 'entered' }
    | { readonly kind: 'computed'; readonly calculation: CalculationKind; readonly operands: CalculationOperands; readonly pins: readonly string[] };

export type ValuationResult
  = | { readonly ok: true; readonly amount: string; readonly derivation: Derivation }
    | { readonly ok: false; readonly issue: ElementIssue };

const ROUNDING = roundingPolicy({ mode: 'half_up', scale: 2, point: 'input_line' });

const decimal = (value: string) => DECIMAL.test(value.trim());

/**
 * Values one input line with one of the four closed Calculation Kinds, refused when the element
 * does not allow the kind or an operand is malformed. The amount is rounded to the cent once, at
 * the line (the processor owns every other rounding step). Never a tax, a charge or a net figure.
 */
export function valueInputLine(input: { allowed: readonly CalculationKind[]; operands: CalculationOperands; currency: string }): ValuationResult {
  const { operands, currency } = input;
  if (!input.allowed.includes(operands.kind)) return { ok: false, issue: { field: ['calculation'], labelKey: `${KEY}.calculation_not_allowed` } };
  const bad = (field: string): ValuationResult => ({ ok: false, issue: { field: ['operands', field], labelKey: `${KEY}.operand` } });
  let amount: Money;
  const pins: string[] = [];
  switch (operands.kind) {
    case 'fixed_amount':
      if (!decimal(operands.amount)) return bad('amount');
      amount = Money.parse(operands.amount.trim(), currency);
      break;
    case 'rate_of_base':
      if (!decimal(operands.rate)) return bad('rate');
      if (!decimal(operands.base)) return bad('base');
      amount = Money.parse(operands.base.trim(), currency).times(Rate.parse(operands.rate.trim()));
      pins.push(`${operands.baseSource}:${operands.baseRef}`);
      break;
    case 'quantity_times_unit':
      if (!decimal(operands.quantity)) return bad('quantity');
      if (!decimal(operands.unitValue)) return bad('unitValue');
      amount = Money.parse(operands.unitValue.trim(), currency).times(Rate.parse(operands.quantity.trim()));
      break;
    default:
      if (!decimal(operands.value)) return bad('value');
      amount = Money.parse(operands.value.trim(), currency);
      pins.push(operands.pin);
      break;
  }
  return {
    ok: true,
    amount: amount.round(ROUNDING).toDecimalString(),
    derivation: { kind: 'computed', calculation: operands.kind, operands, pins },
  };
}
