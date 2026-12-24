/**
 * Operation group `requisitions` of the `recruiting` area, server side (ADR 0070), re-exported by
 * the area's entry point.
 *
 * Commands
 * - `draftRequisition` (create or edit a draft), `submitRequisition` (its first revision, then the
 *   Approval Case of `recruiting.requisition` or, where approval is not required, the wait for
 *   `authoriseRequisitionDirectly`), `amendRequisition` (a new revision with a reason; a material
 *   one goes back to approval while the authorised terms stay in force), `cancelRequisition`,
 *   `freezeRequisition`, `unfreezeRequisition`.
 * - For the offers group, inside its own commands: `reserveSlot`, `consumeSlot`, `releaseSlot`.
 *
 * Queries: `requisitions` (inside the actor's Grants), `requisition` (one, with revisions, Slots,
 * the range snapshot and the actions the actor may take), `myRequisitions` (the manager's lens),
 * `requisitionChoices` (what the form offers).
 *
 * Who acts: a manager for the units they head (with the units under them) or manage people in,
 * under `huvela.recruiting.requisitions_request`; a specialist inside their Grants for
 * `huvela.recruiting.requisitions_manage`. The requester never decides the case.
 *
 * Positions: a Slot reserves headcount on the requisition alone, with its FTE and the relationship
 * it replaces, and leaves `position_id` empty; Slots are not linked to `org` Positions.
 *
 * Port: `recruiting.payRange` (`registerPayRange`), wired to compensation from the composition root.
 * Events `recruiting.requisition.submitted.v1`, `.authorised.v1`, `.amended.v1`, `.cancelled.v1`.
 *
 * Hidden: Slot accounting and its row locks, what is material, the range snapshot, the budget and
 * validity rules, the units a manager may ask for, which revision is in force.
 */
export { MAX_SLOTS, SLOT_EVENT_KINDS, SLOT_STATES, isFilled, slotCounts } from './domain/slots';
export type { SlotCounts, SlotEventKind, SlotState } from './domain/slots';
export { MATERIAL_CHANGES, PAY_PERIODS, REQUISITION_KINDS, materialChanges } from './domain/terms';
export type { MaterialChange, PayPeriod, RequisitionKind, RequisitionTerms } from './domain/terms';
export { AUTHORISATION_MEANS, REQUISITION_STATES } from './schema';
export type { AuthorisationMeans, RequisitionState } from './schema';
export {
  amendRequisition, authoriseRequisitionDirectly, cancelRequisition, draftRequisition, freezeRequisition, requisitionRequestType, submitRequisition,
  unfreezeRequisition,
} from './requisitions';
export type { AmendRequisitionInput, DraftRequisitionInput, RequisitionResult, RequisitionTermsInput } from './requisitions';
export { consumeSlot, releaseSlot, reserveSlot } from './slots';
export { myRequisitions, requisition, requisitionChoices, requisitions } from './reads';
export type {
  BudgetView, MyRequisitionsView, RequisitionAction, RequisitionChoices, RequisitionDetail, RequisitionFilter, RequisitionSummary, RevisionView, SlotLineView,
} from './reads';
export { REQUISITION_REQUEST_TYPE, requisitionKind, requisitionSeries, slotKind } from './kinds';
export { requisitionAmended, requisitionAuthorised, requisitionCancelled, requisitionSubmitted } from './events';
export { registerRequisitions } from './registration';
export * as requisitionsInputs from './inputs';
