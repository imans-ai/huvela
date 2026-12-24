/**
 * Composition registration of operation group `entitlements` of the `time-off` area: its subject
 * kinds, the reconciliation's due work, the opening-balance sheet, its notification type, its Rule
 * Parameter and its reactions to the people area's events. Run at boot by
 * `server/composition/time-off.ts`, in the group order. The Brazilian regimes are registered by
 * `./programming.ts` (`registerPortImplementation` of `entitlementRegimesPort`). Also: the balance
 * adjustments' subject kind and Request Type, and the ledger's reaction to every absence event.
 */
import { registerBalanceAdjustments, registerEntitlements } from '../../areas/time-off';

export function register(): void {
  registerEntitlements();
  registerBalanceAdjustments();
}
