/**
 * Composition registration of operation group `relationships/positions` of the `people` area: the
 * people answer to `org.positionHolders` (holdings, the backfill's rows and link step, the Movements
 * for holders) and to `org.usage` for Positions. Run at boot by `server/composition/people.ts`, in
 * the group order.
 */
import { positionHolderUsage, positionHoldersAnswer } from '../../../areas/people';
import { registerOrgUsage, registerPositionHolders } from '../../../areas/org';

export function register(): void {
  registerPositionHolders(positionHoldersAnswer);
  registerOrgUsage('people.positions', positionHolderUsage);
}
