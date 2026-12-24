/**
 * Operation group `configuration` of the `recruiting` area, client side: the configuration read and
 * commands, the Pipeline Template and close reason forms and the stage editor the Opening page
 * reuses. Re-exported by the area's client entry (`app/areas/recruiting/index.ts`). Never imports
 * `server/`.
 */
export { newIdempotencyKey, reasonName, useConfigurationCommands, useRecruitingConfiguration } from './queries';
export { CLOSE_OUTCOMES, REASON_CLASSES, STAGE_KINDS } from './types';
export type { CloseOutcome, CloseReason, PipelineTemplate, ReasonClass, RecruitingConfiguration, RequisitionApproval, StageKind, StageRow, TemplateStage } from './types';
export { default as CloseReasonForm } from './CloseReasonForm.vue';
export { default as PipelineTemplateForm } from './PipelineTemplateForm.vue';
export { default as StageListEditor } from './StageListEditor.vue';
