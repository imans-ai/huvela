/**
 * The balance-adjustment part of operation group `entitlements` of the `time-off` area, client
 * side, re-exported by the group's client entry. Never imports `server/`.
 *
 * - `AdjustableLots`: one relationship's lots with "Adjust" and "Restore"; `AdjustmentForm`: adjust a lot,
 *   or restore the returned days of an expired one.
 * - Reads and commands: `useAdjustments`, `useRelationshipBalance`, `useRequestAdjustment`,
 *   `useRestoreExpired`, `useWithdrawAdjustment`.
 */
export { default as AdjustmentForm } from './AdjustmentForm.vue';
export { default as AdjustableLots } from './AdjustableLots.vue';
export { useAdjustments, useRelationshipBalance, useRequestAdjustment, useRestoreExpired, useWithdrawAdjustment } from './queries';
export type { AdjustmentBody, RelationshipBalance, RestoreBody } from './queries';
export type { AdjustmentKind, AdjustmentList, AdjustmentResult, AdjustmentState, AdjustmentView } from './types';
