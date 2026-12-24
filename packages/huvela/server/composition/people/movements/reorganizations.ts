/**
 * Composition registration of operation group `movements/reorganizations` of the `people` area: its
 * subject kind, the Reorganization Request Type of the approvals module and the People settings key
 * naming the Reorganization approver. Run at boot by `server/composition/people.ts`, in the group
 * order.
 */
import { registerReorganizations } from '../../../areas/people';

export function register(): void {
  registerReorganizations();
}
