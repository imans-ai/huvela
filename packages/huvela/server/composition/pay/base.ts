/**
 * Composition registration of operation group `base` of the `pay` area: the Brazil pack's
 * `pay.statutory`, the minimum wage dataset and the packs' rules for the salary floor, the group's
 * own registrations, the fact group `base_pay` with the `people` area's registry (from then on a
 * hire of a relationship on payroll requires it), the Person Record tab's rule and the import sheet
 * `pay.base_pay`. Run at boot by `server/composition/pay.ts`, in the group order.
 */
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { registerSheet } from '../../kernel/import';
import { registerRuleImplementation } from '../../kernel/rules';
import { registerFactGroup, registerRecordTabRule } from '../../areas/people/ports';
import { basePayGroup, basePaySheet, payTabRule, registerPayBase } from '../../areas/pay';
import { brMinimumWage, brPayStatutory, brSalaryFloor } from '../../packs/br/pay';
import { genericSalaryFloor } from '../../packs/generic/pay';

export function register(): void {
  registerPortImplementation(brPayStatutory);
  registerDataset(brMinimumWage);
  registerRuleImplementation(brSalaryFloor, genericSalaryFloor);
  registerPayBase();
  registerFactGroup(basePayGroup);
  registerRecordTabRule(payTabRule);
  registerSheet(basePaySheet);
}
