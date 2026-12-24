/**
 * Composition registration of operation group `results` of the `payroll` area: the subject kinds of
 * Result Versions and of the matching queue. Run at boot by `server/composition/payroll.ts`, in the
 * group order.
 */
import { registerPayrollResults, resultSheet } from '../../areas/payroll';
import { registerSheet } from '../../kernel/import';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerPayrollResults();
  registerSheet(resultSheet);
  registerAnalytics();
}
