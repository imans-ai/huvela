/**
 * Composition registration of operation group `identity/protected` of the `people` area: its
 * subject kinds, the "Statutory and quota" tab's rule, the quota-expiry due-work handler and the
 * self rule's write on `huvela.self.use`. Run at boot by `server/composition/people.ts`, in the
 * group order.
 */
import { registerProtected } from '../../../areas/people';

export function register(): void {
  registerProtected();
}
