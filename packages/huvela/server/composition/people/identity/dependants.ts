/**
 * Composition registration of operation group `identity/dependants` of the `people` area: its
 * subject kinds, the Dependants tab's rule, worklists, the Request Types of the person's own
 * proposals, the evidence due-work handler, the demonstration Designation purpose and the self
 * rule's write on `huvela.self.use`. Run at boot by `server/composition/people.ts`, in the group
 * order.
 */
import { registerDependants } from '../../../areas/people';

export function register(): void {
  registerDependants();
}
