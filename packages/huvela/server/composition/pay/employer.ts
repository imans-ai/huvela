/**
 * Composition registration of operation group `employer` of the `pay` area: the subject kinds of
 * Employer Pay Settings and Tax Allocations (their pack part is the `tax` group's `pay.records`).
 * Run at boot by `server/composition/pay.ts`, in the group order.
 */
import { registerPayEmployer } from '../../areas/pay';

export function register(): void {
  registerPayEmployer();
}
