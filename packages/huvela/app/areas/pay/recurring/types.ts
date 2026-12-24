/**
 * The shapes the `recurring` client group reads and sends, mirroring the routes under
 * `/api/huvela/ui/pay/recurring` and the fact group `pay.recurring` (client code never imports server
 * code, not even types).
 */
import type { CalculationKind, ElementKind } from '../elements/types';

/** Where a line comes from: a Movement (contractual) or one of the commands' origins. */
export const COMMAND_ORIGINS = ['manual', 'enrolment', 'collective_clause', 'court_order', 'government_instruction'] as const;
export type CommandOrigin = (typeof COMMAND_ORIGINS)[number];
export type RecurringOrigin = 'movement' | CommandOrigin;

/** The Movement-form step of the fact group `pay.recurring` (`<group>.<fact group code>`). */
export const RECURRING_STEP = 'recurring.pay.recurring';

/** The terms of a line, by Calculation Kind; the server values them. */
export interface RecurringTerms {
  readonly kind: CalculationKind;
  readonly amount?: string | null;
  readonly rate?: string | null;
  readonly quantity?: string | null;
  readonly unitValue?: string | null;
  readonly parameter?: string | null;
}

export type RecurringStatus = 'active' | 'scheduled' | 'ended';

export interface RecurringView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly elementId: string;
  readonly elementCode: string;
  readonly elementNames: Readonly<Record<string, string>>;
  readonly elementLabelKey: string | null;
  readonly elementKind: ElementKind | null;
  readonly channel: 'movement' | 'command';
  readonly origin: RecurringOrigin;
  readonly authorisationId: string | null;
  readonly decisionRef: string | null;
  /** `null` when the viewer's rule does not cover the terms. */
  readonly terms: RecurringTerms | null;
  readonly status: RecurringStatus;
  readonly from: string | null;
  readonly to: string | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

/** One element of the set a Movement carries. */
export interface RecurringFactElement {
  readonly elementId: string;
  readonly terms: RecurringTerms;
}

/** What the step sends under `pay.recurring`: the whole set after the Movement. */
export interface RecurringFact {
  readonly elements?: readonly RecurringFactElement[];
}

/** The terms as a form holds them: every field a string; the rate as a percentage. */
export interface TermsState {
  kind: CalculationKind;
  amount: string;
  percent: string;
  quantity: string;
  unitValue: string;
  parameter: string;
}

const decimal = (value: string) => value.trim().replace(',', '.');
const NUMBER = /^\d+(?:\.\d+)?$/;

/** A percentage typed by a person (`45`, `12,5`) as the fraction the server keeps (`0.45`, `0.125`), without floats; `null` when it is not a number. */
export function fractionOf(percent: string): string | null {
  const text = decimal(percent);
  if (!NUMBER.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  const digits = `${whole.padStart(3, '0')}${fraction}`;
  const cut = digits.length - fraction.length - 2;
  const result = `${digits.slice(0, cut)}.${digits.slice(cut)}`.replace(/^0+(?=\d)/, '').replace(/\.?0+$/, '');
  return result === '' ? '0' : result;
}

/** A fraction the server keeps (`0.45`) as the percentage a person reads (`45`), without floats. */
export function percentOf(rate: string): string {
  if (!NUMBER.test(rate)) return rate;
  const [whole = '0', fraction = ''] = rate.split('.');
  const padded = fraction.padEnd(2, '0');
  const result = `${whole}${padded.slice(0, 2)}.${padded.slice(2)}`.replace(/^0+(?=\d)/, '').replace(/\.?0*$/, '');
  return result === '' ? '0' : result;
}

/** The form state of terms, from what the server sent. */
export function termsState(terms: RecurringTerms | null | undefined, fallback: CalculationKind): TermsState {
  return {
    kind: terms?.kind ?? fallback,
    amount: terms?.amount ?? '',
    percent: terms?.rate ? percentOf(terms.rate) : '',
    quantity: terms?.quantity ?? '',
    unitValue: terms?.unitValue ?? '',
    parameter: terms?.parameter ?? '',
  };
}

/** The terms the server takes, from the form state: only the fields of the kind. */
export function termsOf(state: TermsState): RecurringTerms {
  if (state.kind === 'fixed_amount') return { kind: state.kind, amount: decimal(state.amount) };
  if (state.kind === 'rate_of_base') return { kind: state.kind, rate: fractionOf(state.percent) ?? decimal(state.percent) };
  if (state.kind === 'quantity_times_unit') return { kind: state.kind, quantity: decimal(state.quantity), unitValue: decimal(state.unitValue) };
  return { kind: state.kind, parameter: state.parameter.trim() };
}
