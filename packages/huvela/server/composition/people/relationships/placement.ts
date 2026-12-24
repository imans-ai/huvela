/**
 * Composition registration of operation group `relationships/placement` of the `people` area: its
 * four fact groups and people-list contributions, and the `people` answer to `org.usage`, so that a
 * unit, Job or Cost Centre an assignment or a Cost Allocation points at cannot be closed. Run at boot
 * by `server/composition/people.ts`, in the group order.
 */
import { placementUsage, registerRelationshipsPlacement } from '../../../areas/people';
import { registerOrgUsage } from '../../../areas/org';

export function register(): void {
  registerRelationshipsPlacement();
  registerOrgUsage('people', placementUsage);
}
