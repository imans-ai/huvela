/**
 * Composition registration of operation group `movements/history` of the `people` area: the
 * History tab's rule on the Person Record. Contributors of other areas register their entries
 * from their own composition files (`registerHistoryContributor`). Run at boot by
 * `server/composition/people.ts`, in the group order.
 */
import { registerMovementsHistory } from '../../../areas/people';

export function register(): void {
  registerMovementsHistory();
}
