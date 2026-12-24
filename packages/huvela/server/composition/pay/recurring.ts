/**
 * Composition registration of operation group `recurring` of the `pay` area: the group's own
 * registrations (subject kind, the capability `huvela.pay.manage`) and the fact group
 * `pay.recurring` with the `people` area's registry, which `hire`, `pay_change` and `job_change`
 * may carry. Run at boot by `server/composition/pay.ts`, in the group order.
 */
import { registerFactGroup } from '../../areas/people/ports';
import { recurringGroup, registerPayRecurring } from '../../areas/pay';

export function register(): void {
  registerPayRecurring();
  registerFactGroup(recurringGroup);
}
