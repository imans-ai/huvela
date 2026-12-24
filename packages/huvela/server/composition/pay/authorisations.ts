/**
 * Composition registration of operation group `authorisations` of the `pay` area: the subject kinds
 * of Deduction Authorisations and Opposition Records. Run at boot by `server/composition/pay.ts`,
 * in the group order.
 */
import { registerPayAuthorisations } from '../../areas/pay';

export function register(): void {
  registerPayAuthorisations();
}
