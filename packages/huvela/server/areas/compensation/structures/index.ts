/**
 * Operation group `structures` of the `compensation` area, server side (ADR 0060): pay guidance.
 * Re-exported by the area's entry point.
 *
 * Commands
 * - `saveGrade`; `mapJobToGrade` (a dated Job Grade Mapping, for the Organization or one Legal
 *   Entity, with evaluation evidence); `applyGradeShortcut` (`per_level` or `per_job`).
 * - `savePayPlan`: the record of a job-and-salary plan, evidence only.
 * - `saveStructure`, `setRangeAudiences`, `retireStructure`.
 * - Drafts: `saveStructureDraft`, `upliftDraft`, `deriveDraft`, `simulateDraft`, `discardDraft`;
 *   `publishStructureVersion` (a Change at the draft's date; publish Permission on the route) and
 *   `correctStructureVersion` (a Correction with a reason).
 *
 * Queries
 * - `rangeFor(ctx, { subject: { relationshipId } | { proposedHire }, date })` and `rangesFor`
 *   (batched): the range or `{ status: 'none', reason }` (`kind_not_covered`, `not_configured`,
 *   `no_mapping`); `positionInRange(ctx, { relationshipIds, date })`: Reference Pay at FTE,
 *   compa-ratio, Range Position (unclamped) and Step, or why none (`pay_unsupported` until the
 *   adapter over the `pay` area's `payFacts` is registered). These run no access projection: the
 *   caller decides access for its own subject.
 * - Screens: `listGrades`, `gradeMappings`, `listPayPlans`, `listStructures`, `getStructure`,
 *   `listDrafts`, `getDraft`, `compareVersions`, `compensationPolicies`, `architectureStatus`,
 *   `previewRange`; `myRange` (the section of `pay`'s My pay page) and `teamPay`, which apply each
 *   structure's range audiences, for workers only.
 *
 * Pay guidance on proposals
 * - The fact group `pay_placement` (`payPlacementGroup`, registered from composition): a Step and an
 *   exceptional grade, which `hire`, `job_change`, `pay_change` and `transfer` may carry; `rangeFor`
 *   and `positionInRange` read it (the Step, the overriding grade).
 * - `reviewPayProposal(ctx, proposal)`: a proposal (for a relationship or a proposed hire) against
 *   the range once it holds: status, range, positions before and after, increase, warnings, exported
 *   facts and pins. It never blocks. Registered as the Movement review (`movementPayReview`) and as
 *   the Collective Adjustment's row reviewer (`adjustmentPayReview`); `payProposalReview` is the
 *   Movement form's panel, with access.
 * - Off-cycle Pay Changes: `proposeOffCycleChange`, `submitOffCycleChange`,
 *   `withdrawOffCycleChange`, reads `offCycleChange` and `offCycleChanges`; the Request Type
 *   `compensation.off_cycle_pay_change` (`offCycleRequestType`) and the authority kind
 *   `compensation.off_cycle_change` (`offCycleAuthority`); an approval applies the `pay_change`.
 * - Worklists `belowMinimum` and `outsideRange`, computed on read.
 *
 * Ports (in `./ports.ts`): `payFacts` / `registerPayFacts` for the `pay` area's adapter; the pack port
 * `compensation.payBasis`; the six policy Rule Parameters; events `structureVersionPublished`,
 * `gradeMappingChanged`.
 *
 * Hidden: scope resolution by containment, normalisation to the structure's basis at FTE, Step
 * rules, rounding of draft tools, the immutable version Timeline and the simulation snapshot.
 */
export { RED_CIRCLE_TREATMENTS, COMPENSATION_POLICIES, payBasisPort, payFacts, registerPayFacts, gradeMappingChanged, structureVersionPublished } from './ports';
export type { BasePaySegment, PayBasisPort, PayFacts, PayFactsPort, RedCircleTreatment, ReferencePayReading } from './ports';
export {
  EVALUATION_METHODS, PAY_BASES, PLAN_INSTRUMENTS, PROMOTION_CRITERIA, RANGE_AUDIENCES, REFERENCE_MEASURES, SCOPE_KINDS, STEP_ENFORCEMENTS,
} from './schema';
export type {
  EvaluationMethod, PayBasis, PlanInstrument, PromotionCriteria, RangeAudience, RangeContent, ReferenceMeasure, ScopeKind, SimulationGroup,
  SimulationSnapshot, StepContent, StepEnforcement, StructureContent, StructureScope,
} from './schema';
export { applyGradeShortcut, gradeMappings, listGrades, mapJobToGrade, saveGrade } from './grades';
export type { GradeInput, GradeShortcut, GradeView, MappingInput, MappingReading, MappingRowView } from './grades';
export { listPayPlans, savePayPlan } from './pay-plans';
export type { PayPlanInput, PayPlanView } from './pay-plans';
export { compareVersions, getStructure, listStructures, retireStructure, saveStructure, setRangeAudiences } from './structures';
export type { StructureDetail, StructureInput, StructureView, VersionView } from './structures';
export {
  correctStructureVersion, deriveDraft, discardDraft, getDraft, listDrafts, publishStructureVersion, saveStructureDraft, simulateDraft, upliftDraft,
} from './drafts';
export type { DraftInput, DraftView } from './drafts';
export { disclosedJobRange, myRange, positionInRange, previewRange, rangeFor, rangesFor, teamPay } from './ranges';
export type { MyRangeRow, NoRangeReason, PayReadingState, PositionAnswer, ProposedHire, RangeAnswer, RangeFound, RangeShown, TeamPayRow } from './ranges';
export { compensationPolicies } from './policies';
export type { PolicyCell, PolicyRow } from './policies';
export { architectureStatus } from './overview';
export type { ArchitectureStatus } from './overview';
export { EMPTY_PLACEMENT } from './domain/placement';
export type { PayPlacementFact } from './domain/placement';
export { REVIEW_WARNINGS } from './domain/review';
export type { ReviewFacts, ReviewWarningCode } from './domain/review';
export { PAY_PLACEMENT_GROUP, payPlacementGroup } from './placement';
export { adjustmentPayReview, movementPayReview, payProposalReview, reviewPayProposal } from './review';
export type { MeasuredPay, PayProposal, PayProposalPanel, PayProposalReview, PayReviewStatus, PayReviewWarning } from './review';
export {
  OFF_CYCLE_AUTHORITY, OFF_CYCLE_REQUEST, offCycleAuthority, offCycleChange, offCycleChanges, offCycleRequestType, proposeOffCycleChange, submitOffCycleChange,
  withdrawOffCycleChange,
} from './off-cycle';
export type { OffCycleChangeView, ProposeOffCycleInput } from './off-cycle';
export { OFF_CYCLE_STATES } from './schema';
export type { OffCycleProposal, OffCycleReview, OffCycleState } from './schema';
export { belowMinimum, outsideRange } from './worklists';
export type { Worklist, WorklistKind, WorklistRow } from './worklists';
export { registerCompensationStructures } from './registration';
export * as compensationStructuresInputs from './inputs';
export { compensationSettings, compensationSettingsInput, readCompensationSettings, saveCompensationSettings } from './defaults-settings';
