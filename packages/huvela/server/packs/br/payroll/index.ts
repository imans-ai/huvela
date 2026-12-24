/**
 * The Brazil Country Pack's implementations of the `payroll` area's pack ports, one file per port,
 * registered from the area's composition parts.
 *
 * The Statutory Dataset of payment deadlines per Run Kind (`payroll.payment-deadlines`) that the
 * `payroll.calendar` port reads through `paymentDeadline`. `brPayrollDatasets` is what the
 * `payroll` area's composition registers.
 */
import type { StatutoryDataset } from '../../../kernel/country/ports';
import { brPaymentDeadlines } from './datasets/payment-deadlines';

export * from './calendar';
export * from './quantities';
export * from './handoff';
export * from './engine';

export { brPaymentDeadlines };
export { checkPaymentDeadlines, paymentDeadline } from './domain/deadlines';
export type { CalendarDeadlineRule, DeadlineAnchor, PaymentDeadline, PaymentDeadlineReading, PaymentDeadlinesContent } from './domain/deadlines';
export { BR_PAYROLL_NEEDS_VALIDATION } from './needs-validation';

export const brPayrollDatasets: StatutoryDataset[] = [brPaymentDeadlines];
