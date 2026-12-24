/**
 * The Brazil pack's implementation of the `payroll.calendar` port
 * (not legal advice).
 *
 * - Run Kinds: `regular`, `advance`, `thirteenth_first`, `thirteenth_second`, `profit_sharing` and
 *   `supplementary` (population runs); `vacation` and `termination` (Individual Runs).
 * - Payment deadlines: the rules of the Statutory Dataset `payroll.payment-deadlines`, read through
 *   `paymentDeadline`. A rule the dataset leaves unconfirmed (the 13th instalments, vacation and
 *   termination: how a non-business day moves them is not settled) reaches the run as an
 *   unconfirmed deadline, never a date. Individual Runs carry a separate planning date from their
 *   source facts. Kinds the dataset does not list have none.
 */
import { type PaymentDeadlineAnswer, type PayrollCalendarPort, type RunKindDefinition, payrollCalendarPort } from '../../../areas/payroll/ports';
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';
import { type PaymentDeadlinesContent, paymentDeadline } from './domain/deadlines';

const KEY = 'huvela.pack.br.payroll.run_kinds';

const KINDS: readonly RunKindDefinition[] = [
  { code: 'regular', labelKey: `${KEY}.regular`, population: true },
  { code: 'advance', labelKey: `${KEY}.advance`, population: true },
  { code: 'thirteenth_first', labelKey: `${KEY}.thirteenth_first`, population: true },
  { code: 'thirteenth_second', labelKey: `${KEY}.thirteenth_second`, population: true },
  { code: 'profit_sharing', labelKey: `${KEY}.profit_sharing`, population: true },
  { code: 'supplementary', labelKey: `${KEY}.supplementary`, population: true },
  { code: 'vacation', labelKey: `${KEY}.vacation`, population: false },
  { code: 'termination', labelKey: `${KEY}.termination`, population: false },
];

/** The supplementary run is paid by the same rule as the monthly one. */
const DEADLINE_OF: Readonly<Record<string, string>> = { supplementary: 'regular' };

const calendar: PayrollCalendarPort = {
  runKinds(date) {
    const { year } = LocalDate.parts(date);
    return KINDS.map((kind) => {
      if (kind.code === 'thirteenth_first') return { ...kind, opensFrom: LocalDate.of(year, 2, 1), opensThrough: LocalDate.of(year, 11, 30), planningPayBy: LocalDate.of(year, 11, 30) };
      if (kind.code === 'thirteenth_second') return { ...kind, opensFrom: LocalDate.of(year, 12, 1), opensThrough: LocalDate.of(year, 12, 31), planningPayBy: LocalDate.of(year, 12, 20) };
      return kind;
    });
  },
  deadlinesDataset: 'payroll.payment-deadlines',
  paymentDeadline({ runKind, periodTo, content }): PaymentDeadlineAnswer {
    const reading = paymentDeadline(content as PaymentDeadlinesContent, DEADLINE_OF[runKind] ?? runKind);
    if (reading.status === 'none') return { status: 'none' };
    if (reading.status === 'unconfirmed') return { status: 'unconfirmed', source: reading.source };
    switch (reading.anchor) {
      case 'period_end':
        return { status: 'found', rule: reading.rule, anchor: periodTo, source: reading.source };
      case 'year_start':
        return { status: 'found', rule: reading.rule, anchor: LocalDate.of(LocalDate.parts(periodTo).year, 1, 1), source: reading.source };
      default:
        return { status: 'unconfirmed', source: reading.source };
    }
  },
};

/** Brazilian Run Kinds and payment deadlines. */
export const brPayrollCalendar = implementPort(br, payrollCalendarPort, calendar);
