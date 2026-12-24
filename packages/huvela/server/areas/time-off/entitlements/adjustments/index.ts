/**
 * The balance-adjustment part of operation group `entitlements`, re-exported by the group's entry.
 *
 * - Commands: `requestBalanceAdjustment` (routed, Request Type `time-off.balance_adjustment`),
 *   `withdrawBalanceAdjustment`, `restoreExpired`.
 * - Read: `balanceAdjustments`.
 * - For the area: `followAbsence`, the ledger kept in step with an absence's believed segments after
 *   any change, run from every absence event and by the changes' own commands.
 *
 * Hidden: the posting keys, the new lot of a restoration, the case's revision, which lot a changed
 * segment draws on.
 */
export {
  BALANCE_ADJUSTMENT_TYPE, balanceAdjustmentType, balanceAdjustments, requestBalanceAdjustment, restoreExpired, withdrawBalanceAdjustment,
} from './adjustments';
export type { BalanceAdjustmentInput, BalanceAdjustmentResult, BalanceAdjustmentView, RestoreExpiredInput } from './adjustments';
export { followAbsence } from './follow';
export { balanceAdjustmentKind } from './kinds';
export { registerBalanceAdjustments } from './registration';
export { ADJUSTMENT_KINDS, ADJUSTMENT_STATES } from './schema';
export type { AdjustmentKind, AdjustmentState } from './schema';
export * as adjustmentsInputs from './inputs';
