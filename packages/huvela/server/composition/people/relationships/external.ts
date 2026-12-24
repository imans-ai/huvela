/**
 * Composition registration of operation group `relationships/external` of the `people` area: its
 * subject kinds, the people list's worklist and filter, the due-work handler and the reaction to a
 * confirmed contractor or external worker. Run at boot by `server/composition/people.ts`, in the
 * group order (after `relationships/core`, whose event it subscribes to).
 */
import { registerRelationshipsExternal } from '../../../areas/people';

export function register(): void {
  registerRelationshipsExternal();
}
