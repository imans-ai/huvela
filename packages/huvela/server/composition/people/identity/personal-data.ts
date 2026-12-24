/**
 * Composition registration of operation group `identity/personal-data` of the `people` area: its
 * subject kinds, the Personal Data Change Request type, its Notification types, the preferred names
 * and contact signals of `identity/persons`, the Person Record tab, the immigration worklist and
 * due work, the policies settings key and the derived rules of `huvela.self.use` and
 * `huvela.people.manage`. Run at boot by `server/composition/people.ts`, in the group order.
 */
import { registerPersonalData } from '../../../areas/people';

export function register(): void {
  registerPersonalData();
}
