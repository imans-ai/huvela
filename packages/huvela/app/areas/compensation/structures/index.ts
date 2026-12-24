/**
 * Operation group `structures` of the `compensation` area, client side: re-exported by the area's
 * client entry (`app/areas/compensation/index.ts`). Never imports `server/`; the response types in
 * `./model` mirror the routes under `/api/huvela/ui/compensation/`.
 *
 * - Page bodies: `CompensationOverview`, `GradesScreen` (grades, mappings with evidence, Pay
 *   Plans), `StructuresScreen`, `StructureScreen`, `DraftScreen`, `PoliciesScreen`, and for
 *   managers `TeamPayScreen`.
 * - `MyRangeSection`: compensation's section of the `pay` area's My pay page, for the frame that
 *   page offers.
 * - `RangeBar`: a range with its Steps and an optional marker, for any screen (the Movement form's
 *   compensation step, offers, the Person Record tab).
 * - Pay guidance on proposals: the Movement-form step of the fact group `pay_placement`
 *   (`PayPlacementStep`) and the compensation panel (`PayReviewPanel`, the proposal on a range bar
 *   with the review's warnings) for `hire`, `job_change`, `pay_change` and `transfer`, both
 *   registered here; `PayChangesScreen`, the body of `/huvela/compensation/pay-changes` (Off-cycle
 *   Pay Changes); the worklists on the overview.
 * - Reads: `useArchitectureStatus`, `useGrades`, `useGradeMappings`, `usePayPlans`, `useStructures`,
 *   `useStructure`, `useDrafts`, `useDraft`, `usePolicies`, `useMyRange`, `useTeamPay`,
 *   `useWorklist`, `useOffCycleChanges`.
 */
import { registerMovementPanel, registerMovementStep } from '../../people';
import { PAY_PLACEMENT_STEP, PAY_REVIEW_PANEL, REVIEWED_TYPES } from './model';
import PayPlacementStep from './PayPlacementStep.vue';
import PayReviewPanel from './PayReviewPanel.vue';

registerMovementStep({ id: PAY_PLACEMENT_STEP, labelKey: 'huvela.compensation.structures.placement.group', order: 75, component: PayPlacementStep });
registerMovementPanel({ id: PAY_REVIEW_PANEL, labelKey: 'huvela.compensation.structures.review.title', order: 20, appliesTo: REVIEWED_TYPES, component: PayReviewPanel });

export {
  useArchitectureStatus, useDraft, useDrafts, useGradeMappings, useGrades, useMyRange, useOffCycleChanges, usePayPlans, usePolicies, useStructure, useStructures,
  useTeamPay, useWorklist,
} from './queries';
export { PAY_PLACEMENT_STEP, PAY_REVIEW_PANEL, barPosition, formatMoney, percentOf } from './model';
export type {
  ArchitectureStatus, DraftDetail, GradeRow, MyRangeView, OffCycleChangeView, PayPlacementValue, PayPlanRow, PayProposalPanel, PoliciesView, Range, RangeFound,
  RangeShown, SimulationSnapshot, StructureDetail, StructureRow, TeamPayView, Worklist, WorklistRow,
} from './model';
export { default as CompensationOverview } from './CompensationOverview.vue';
export { default as AudiencesForm } from './AudiencesForm.vue';
export { default as PayChangesScreen } from './PayChangesScreen.vue';
export { default as DraftScreen } from './DraftScreen.vue';
export { default as GradesScreen } from './GradesScreen.vue';
export { default as MyRangeSection } from './MyRangeSection.vue';
export { default as PoliciesScreen } from './PoliciesScreen.vue';
export { default as RangeBar } from './RangeBar.vue';
export { default as StructureScreen } from './StructureScreen.vue';
export { default as StructuresScreen } from './StructuresScreen.vue';
export { default as TeamPayScreen } from './TeamPayScreen.vue';
