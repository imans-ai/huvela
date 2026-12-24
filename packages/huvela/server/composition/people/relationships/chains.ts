/**
 * Composition registration of operation group `relationships/chains` of the `people` area: its
 * Request Types, the chain check the core group runs before a confirmation, its Notification type,
 * its due work, its list and Person Record contributions and its Home card. Run at boot by
 * `server/composition/people.ts`, in the group order (after the core group, whose registries it
 * fills).
 */
import { registerRelationshipsChains } from '../../../areas/people';

export function register(): void {
  registerRelationshipsChains();
}
