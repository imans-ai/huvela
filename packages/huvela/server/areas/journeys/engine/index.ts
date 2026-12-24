/**
 * Operation group `engine` of the `journeys` area, server side (ADR 0080, ADR 0081, ADR 0083),
 * re-exported by the area's entry point:
 *
 * - Journey Templates: `saveTemplateDraft`, `publishTemplate`, `retireTemplate`,
 *   `reorderTemplates`, `templates`, `template`.
 * - `resolve(ctx, { templateVersionId? | templateId? | kind, relationshipId, date })`: the items a
 *   run gets with an explanation per template and per item (the editor's preview and the start).
 * - Journeys: `openJourney` (idempotent on the trigger), `releaseJourney`, `cancelJourney`,
 *   `bindRole`, `addTask`, `waiveItem`, `previewDateChange`, `applyDateChange`; for the area's other
 *   groups, inside their own commands: `startJourney`, `releaseRun`, `cancelRun`, `moveDates`,
 *   `bindHolder`.
 * - Reads: `journey`, `journeysOf`, `board`, `myJourneys`, `teamJourneys`, `metrics`, `holdings`.
 * - The registries (`registerJourneyAction`, `registerCollectionSection`, `registerKitItem`,
 *   `registerProtectionSource`, `registerHoldingsSource`) and the pack port `journeys.blocks` are in
 *   the area's `ports.ts`; `registerEngine` and the reactions to the `tasks` events are for the
 *   composition file.
 *
 * Hidden: template selection and conditions, the Pack Block, the Checklist a Journey is, Reference
 * Dates and rescheduling, reversal on cancellation, the statutory and operational rule.
 */
export {
  APPLICABILITIES, ITEM_CLASSES, ITEM_ORIGINS, ITEM_TASK_STATES, JOURNEY_KINDS, JOURNEY_STATES, REFERENCE_DATES, REVERSAL_OUTCOMES, TEMPLATE_STATES, TRIGGER_KINDS,
  WAIVER_CLASSES, primaryReference,
} from './domain/model';
export type {
  Applicability, Completion, DueRule, ItemClass, ItemOrigin, ItemOwner, ItemTaskState, JourneyKind, JourneyState, PackBlock, PackItem, Phase, ReversalOutcome,
  TemplateDefinition, TemplateItem, TemplateState, TriggerKind, WaiverClass,
} from './domain/model';
export type { ItemExplanation, ResolvedItem, TemplateExplanation } from './resolve';
export type { ItemMove } from './domain/plan';
export { journeyKind, templateKind, templateVersionKind } from './kinds';
export { journeyCancelled, journeyCompleted, journeyOpened } from './events';
export { publishTemplate, reorderTemplates, retireTemplate, saveTemplateDraft, template, templates } from './templates';
export type { SaveDraftInput, TemplateDetail, TemplateSummary, TemplateVersionView } from './templates';
export { resolve } from './resolution';
export type { ResolveInput } from './resolution';
export type { ChosenTemplate, JourneySnapshot } from './snapshot';
export {
  addTask, applyDateChange, bindHolder, bindRole, cancelJourney, cancelRun, moveDates, openJourney, previewDateChange, releaseJourney, releaseRun, startJourney, waiveItem,
} from './journeys';
export type {
  AddTaskInput, BindRoleInput, DateChangeInput, DateChangePreview, JourneyChanged, JourneyTrigger, OpenJourneyInput, OpenedJourney, WaiveItemInput,
} from './journeys';
export { board, dueWithin, holdings, journey, journeysOf, metrics, myJourneys, teamJourneys } from './reads';
export type { Board, BoardFilters, HoldingsView, JourneyCard, JourneyItemView, JourneyMetrics, JourneyView, MyJourney, MyJourneys } from './reads';
export type { Holding, HoldingsSourceDefinition, JourneyActionDefinition, JourneyActionStart } from './ports';
export { registerJourneyAction } from './ports';
export { isJourneyList, onChecklistCompleted, onTaskClosed } from './sync';
export { registerEngine } from './registration';
export * as engineInputs from './inputs';
