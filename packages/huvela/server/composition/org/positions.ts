/**
 * Composition registration of operation group `positions` of the `org` area: the subject kind of a
 * Position, the `org.usage` answer for Positions (a unit or Job a Position points at cannot be
 * closed) and the Positions import sheet. Run at boot by `server/composition/org.ts`, in the group
 * order. The people answer to `org.positionHolders` is registered by `people`'s
 * `relationships/positions` composition file.
 */
import { positionUsage, positionsSheet, registerOrgPositions, registerOrgUsage } from '../../areas/org';
import { registerSheet } from '../../kernel/import';

export function register(): void {
  registerOrgPositions();
  registerOrgUsage('org.positions', positionUsage);
  registerSheet(positionsSheet);
}
