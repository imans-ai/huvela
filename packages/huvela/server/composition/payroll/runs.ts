/**
 * Composition registration of operation group `runs` of the `payroll` area: the area's subject
 * kinds and capabilities, the `payroll.calendar` implementations of the Brazil and `generic` packs
 * with the Brazil pack's payment deadline dataset, and the Request Type `payroll.run_approval`. Run
 * at boot by `server/composition/payroll.ts`, in the group order.
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { individualRunSource, registerInputSource, registerPayrollRuns, runApprovalType } from '../../areas/payroll';
import { brPayrollCalendar, brPayrollDatasets, brPayrollQuantities } from '../../packs/br/payroll';
import { genericPayrollCalendar } from '../../packs/generic/payroll';

export function register(): void {
  registerPortImplementation(brPayrollCalendar, genericPayrollCalendar, brPayrollQuantities);
  registerInputSource(individualRunSource);
  registerDataset(...brPayrollDatasets);
  registerPayrollRuns();
  registerRequestType(runApprovalType);
}
