/**
 * The `generic` Country Pack's implementation of the `payroll.calendar` port: the Run Kind
 * `regular` and no statutory deadline. Organization-defined kinds with no statutory meaning are not
 * built yet.
 */
import { type PayrollCalendarPort, payrollCalendarPort } from '../../../areas/payroll/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

const calendar: PayrollCalendarPort = {
  runKinds: () => [{ code: 'regular', labelKey: 'huvela.payroll.run_kinds.regular', population: true }],
  deadlinesDataset: null,
  paymentDeadline: () => ({ status: 'none' }),
};

/** The run kind every country has. */
export const genericPayrollCalendar = implementPort(generic, payrollCalendarPort, calendar);
