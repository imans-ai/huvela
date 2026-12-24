/**
 * Operation group `entitlements` of the `time-off` area, server side (ADR 0031), re-exported by the
 * area's entry point.
 *
 * - Reads: `balances` (per type and lot: earned, taken, scheduled, sold, expired, reserved,
 *   available, deadlines; `unknown` or `unsupported` rather than a computed zero) and `ledger`, HR's,
 *   through a Grant; `assignmentConflicts`; `listPolicies`, `policyDetail`, `simulatePolicy`.
 * - Commands: `savePolicy` (a new immutable version), `assignPolicy` / `resolveAssignmentConflict`,
 *   `reconcile`. The opening-balance sheet's steps are the sheet's own.
 * - Ports (`ports.ts`): `entitlementRegimesPort`, `registerWorkPattern`, the nominal workday
 *   parameter. Event `time-off.entitlement.changed.v1`; due work `time-off.reconcile`; sheet
 *   `time-off.opening_balances`; notification `time-off.balance_changed`; the reference Access
 *   Profile `time-off.leave_administrator`.
 *
 * The other groups of the area reach reservation, consumption and reversal (`reservations.ts`),
 * counting (`units.ts`), the lenses (`balances.ts`) and the absence core seam (`absence-core.ts`)
 * through those files, inside their own commands; nothing outside the area does.
 *
 * Hidden: lots and keys, idempotent posting, the method set's cycles and proration, carry-over and
 * expiry, the regime replay and its reconciliation, allocation by deadline, locking.
 */
export { registerWorkPattern } from './ports';
export { assignPolicy, assignmentConflicts, resolveAssignmentConflict } from './assignments';
export type { AssignPolicyInput, AssignmentConflictView } from './assignments';
export { balances, ledger } from './balances';
export type { BalancesView, LedgerEntryView, LotView, TypeBalanceView } from './balances';
export { listPolicies, policyDetail, savePolicy, simulatePolicy } from './policies';
export type { PolicyDetail, PolicyState, PolicyView, SavePolicyInput, SimulatePolicyInput, SimulatedPerson, SimulationView } from './policies';
export { reconcile } from './reconcile';
export { OPENING_BALANCES_SHEET } from './opening';
export { registerEntitlements } from './registration';
export { entitlementChanged } from './events';
export { reconcileWork } from './work';
export { balanceChangedType } from './notices';
export type { PolicyRules as LeavePolicyRules } from './domain/policy';
export { LEAVE_ADMINISTRATOR } from './defaults';
export { REQUEST as TIME_OFF_REQUEST } from './access';
export * as entitlementsInputs from './inputs';
export * from './adjustments';
