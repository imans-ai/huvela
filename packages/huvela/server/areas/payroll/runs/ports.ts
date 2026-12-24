/**
 * Ports declared by operation group `runs` of the `payroll` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * - `payroll.calendar`, not statutory: the Run Kinds a Legal Entity's pack registers (Brazil:
 *   `regular`, `advance`, `thirteenth_first`, `thirteenth_second`, `vacation`, `termination`,
 *   `supplementary`, `profit_sharing`; `generic`: `regular`) and the rule of a run's statutory
 *   payment deadline, read from the pack's deadline dataset and evaluated by the calendar kernel on
 *   the Legal Entity's calendar. A rule the dataset does not settle is `unconfirmed`: the run shows
 *   it so and computes no date. A country without an implementation gets `regular` and no deadline.
 */
import { definePort } from '../../../kernel/country';
import type { DeadlineRule } from '../../../kernel/calendar';
import type { LocalDate } from '../../../kernel/time';

export interface RunKindDefinition {
  readonly code: string;
  readonly labelKey: string;
  /** A population run covers everyone on the schedule; an individual run one relationship. */
  readonly population: boolean;
  readonly opensFrom?: LocalDate;
  readonly opensThrough?: LocalDate;
  readonly planningPayBy?: LocalDate;
}

/** A run's latest lawful payment date, as the pack reads it: a rule and its anchor, unconfirmed, or none. */
export type PaymentDeadlineAnswer
  = | { readonly status: 'found'; readonly rule: DeadlineRule; readonly anchor: LocalDate; readonly source: string }
    | { readonly status: 'unconfirmed'; readonly source: string }
    | { readonly status: 'none' };

export interface PayrollCalendarPort {
  runKinds(date: LocalDate): readonly RunKindDefinition[];
  /** The key of the pack's Statutory Dataset of payment deadlines, or `null` when it has none. */
  readonly deadlinesDataset: string | null;
  /** The deadline of a run, from the dataset's content in force on the period's last day. Pure. */
  paymentDeadline(input: { readonly runKind: string; readonly periodFrom: LocalDate; readonly periodTo: LocalDate; readonly content: unknown }): PaymentDeadlineAnswer;
}

export const payrollCalendarPort = definePort<PayrollCalendarPort>({
  name: 'payroll.calendar',
  statutory: false,
  labelKey: 'huvela.payroll.ports.calendar',
});

export type { DeadlineRule } from '../../../kernel/calendar';

export interface ServiceInterval { readonly from: LocalDate; readonly to: LocalDate }

export interface TwelfthsInput {
  readonly year: number;
  readonly asOf: LocalDate;
  readonly service: readonly ServiceInterval[];
  readonly excluded: readonly ServiceInterval[];
}

export interface VacationQuantityInput {
  readonly startsOn: LocalDate;
  readonly days: number;
  readonly soldDays: number;
  readonly lateDays: number;
  readonly thirteenthAdvance: boolean;
}

export interface NoticeFacts {
  readonly modality: string;
  readonly officialCode: string;
  readonly lastDayWorked: LocalDate;
  readonly terminationDate: LocalDate;
  readonly projectedEnd: LocalDate;
  readonly noticeDays: number;
  readonly noticeRegime: string;
  readonly balanceDays: number | null;
  readonly service: readonly ServiceInterval[];
  readonly excluded: readonly ServiceInterval[];
  readonly vacationSettlement?: unknown;
  readonly fixedTermEarlyEnd?: boolean;
}

export interface PayrollQuantitiesPort {
  twelfths(input: TwelfthsInput): { readonly twelfths: number; readonly months: readonly number[] };
  vacationInputs(grant: VacationQuantityInput): VacationQuantityInput & { readonly payBy: LocalDate };
  terminationInputs(notice: NoticeFacts): NoticeFacts & {
    readonly payBy: LocalDate;
    readonly thirteenthTwelfths: number | null;
    readonly fgtsFinePercent: 0 | 20 | 40 | null;
    readonly status: 'needs_review';
  };
}

export const payrollQuantitiesPort = definePort<PayrollQuantitiesPort>({
  name: 'payroll.quantities', statutory: true, labelKey: 'huvela.payroll.ports.quantities',
});
