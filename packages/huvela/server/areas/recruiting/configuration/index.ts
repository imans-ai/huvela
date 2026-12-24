/**
 * Operation group `configuration` of the `recruiting` area, server side,
 * re-exported by the area's entry point.
 *
 * - `saveSettings`: whether a requisition needs approval (`required`, the default) or is authorised
 *   directly.
 * - `savePipelineTemplate`: a named, ordered list of stages over the closed stage kinds, checked as
 *   an Opening's stages are (one `application`, one `offer` last, `sourcing` only first).
 * - `saveCloseReason`: a reason with its outcome and class; code, outcome and class are fixed once
 *   created. The starter reasons are reference defaults named from the locale files.
 * - `confirmRetentionPeriods` and `retentionPeriods`: the periods of every recruiting activity at a
 *   Legal Entity, confirmed in one step through the `privacy` kernel.
 * - `recruitingConfiguration`: the settings, templates and reasons in one read.
 * - The area's Host Permissions, subject kinds, error factory and "today", which the other groups
 *   use; the stage vocabulary and its pure checks (`domain/model.ts`).
 *
 * Hidden: the defaults while nothing is saved, the pipeline rules, the copy of a template onto an
 * Opening, which activities are the area's.
 */
export { CLOSE_OUTCOMES, MAX_STAGES, REASON_CLASSES, REQUISITION_APPROVAL, STAGE_KINDS, STARTER_CLOSE_REASONS, outcomeFitsClass, stageProblem } from './domain/model';
export type { CloseOutcome, ReasonClass, RequisitionApproval, StageKind, StageLine, StageProblem } from './domain/model';
export { saveSettings, settingsOf } from './settings';
export type { RecruitingSettingsView, SaveSettingsInput } from './settings';
export { pipelineTemplate, pipelineTemplates, savePipelineTemplate } from './templates';
export type { PipelineTemplateInput, PipelineTemplateView, TemplateStageInput, TemplateStageView } from './templates';
export { closeReasons, saveCloseReason } from './close-reasons';
export type { CloseReasonInput, CloseReasonView } from './close-reasons';
export { confirmRetentionPeriods, retentionPeriods } from './retention';
export { recruitingConfiguration } from './reads';
export type { RecruitingConfigurationView } from './reads';
export {
  CONFIDENTIAL_VIEW, HIRING_PAGE, OPENINGS_PAGE, PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_LEAD_PROFILE, RECRUITING_MANAGE, RECRUITING_VIEW, REQUISITIONS_MANAGE,
  REQUISITIONS_PAGE, REQUISITIONS_REQUEST, WORKLIST_PAGE, recruitingToday,
} from './kinds';
export { registerConfiguration } from './registration';
export * as configurationInputs from './inputs';
