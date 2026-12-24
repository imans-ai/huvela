/**
 * Operation group `register` of the `obligations` area, client side, re-exported by the area's
 * client entry (`app/areas/obligations/index.ts`). Never imports `server/`; the response types in
 * `./types` mirror the routes under `/api/huvela/ui/obligations/`.
 *
 * - Reads: `useObligations(filters)`, `useObligation(id)`, `usePersonObligations(personId)` (ready
 *   for the Person Record's tab).
 * - Changes: `useObligationCommands(id)`; the forms `AttemptForm` (a delivery with its evidence) and
 *   `ClosureForm` (not applicable, waived, or a decision on a reversed trigger).
 * - Components: `ObligationList` (a table from `@3xl`, cards below).
 * - Words: `obligationTitle`, `counterpartyText`, `subjectText`, `urgencyBadge`, `progressBadge`,
 *   `actionsOf`, and the worklist's `worklistQuery`.
 */
export { useObligation, useObligationCommands, useObligations, usePersonObligations } from './queries';
export {
  EVIDENCE_LEVELS, OBLIGATION_STATES, URGENCIES, actionsOf, activeFilters, counterpartyText, defaultFilters, obligationTitle, progressBadge, subjectText,
  urgencyBadge, worklistQuery,
} from './types';
export type {
  AttemptView, Badge, Closure, CompletionEvidence, Deliverer, DueExplanation, EvidenceLevel, ObligationChange, ObligationDetail, ObligationRow, ObligationState,
  StateFilter, Urgency, WorklistFilters,
} from './types';
export { default as AttemptForm } from './AttemptForm.vue';
export { default as ClosureForm } from './ClosureForm.vue';
export { default as ObligationList } from './ObligationList.vue';
