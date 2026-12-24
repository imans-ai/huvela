/**
 * Operation group `movements/engine` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - `MovementForm`: the Movement form in a slideover, with its consequence panel beside it (
 *   before and after, findings that take the form to their field, the country's warnings and
 *   readiness, closed periods touched, who decides; updated as the fields change), one step per
 *   fact group from the Movement step registry (other groups and areas contribute theirs with
 *   `registerMovementStep`); the contract terms are the form's own section (`ContractTermsStep`),
 *   kept out of the registry so the hire's draft form, which renders every registered step, keeps
 *   its own contract fields.
 * - `StartMovementButton` (a report's page, the Person Record), `MovementTable`,
 *   `MovementActionForm` (withdraw, cancel), `MovementRouteTrack` (who would decide a draft), the
 *   helpers that put before and after in words (`fieldName`, `entryText`), and the composables of
 *   the Movement routes.
 */
export { default as ContractTermsStep } from './ContractTermsStep.vue';
export { default as MovementForm } from './MovementForm.vue';
export { default as MovementActionForm } from './MovementActionForm.vue';
export { default as MovementTable } from './MovementTable.vue';
export { default as StartMovementButton } from './StartMovementButton.vue';
export {
  useCancelMovement, useCorrectMovement, useMovement, useMovementConsequence, useMovements, useMyMovementRequests, useProposeMovement, useSubmitMovement,
  useWithdrawMovement,
} from './queries';
export type { CorrectPayload, MovementFilters, ProposePayload } from './queries';
export { default as MovementRouteTrack } from './RouteTrack.vue';
export {
  FORM_TYPES, MANAGER_TYPES as MOVEMENT_MANAGER_TYPES, MOVEMENT_STATES, MOVEMENT_TYPES, STATE_COLORS as MOVEMENT_STATE_COLORS, entryText, fieldName, groupsOfType, previewText,
  stepGroupCode,
} from './types';
export type {
  Finding as MovementFinding, FormType, MovementAcceptance, MovementConsequence, MovementDetail, MovementDocument, MovementFormMode, MovementGroupView, MovementList,
  MovementListItem, MovementPage, MovementReview, MovementState, MovementSummary, MovementType, PeriodImpactPreview, PreviewCopy, PreviewEntry, PreviewWord,
} from './types';
