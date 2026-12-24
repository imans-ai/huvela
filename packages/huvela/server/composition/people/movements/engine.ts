/**
 * Composition registration of operation group `movements/engine` of the `people` area: the Movement
 * Request Types (approvals), the Notification types, the capabilities the manager rule may write
 * with, the Merge Fields of Movement Documents, the reaction to a recorded Acceptance, and the
 * Movement Authority kind `people.movement_case` (a Movement's own Approval Case, ADR 0082 and ADR
 * 0175). Run at boot by `server/composition/people.ts`, in the group order.
 */
import { movementCaseAuthority, registerAuthorityKind, registerMovementsEngine } from '../../../areas/people';

export function register(): void {
  registerMovementsEngine();
  registerAuthorityKind(movementCaseAuthority);
}
