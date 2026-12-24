/**
 * Server entry point of the `tasks` kernel module: Task Templates, Checklists and Tasks with their
 * evidence (ADR 0007). A sibling of `approvals`, not part of it: an area keeps its own flow and
 * uses this module for checklists and assigned work.
 *
 * The module's only public surface (ADR 0010):
 *
 * - Templates: `publishTemplateVersion(ctx, { key, name, definition })` (an immutable version; the
 *   same definition again changes nothing), `listTemplates`.
 * - In the area's command: `instantiateChecklist(ctx, { templateVersionId, anchor, subject,
 *   participants? })`, `linkEvidence(ctx, { taskId, evidence })` for the record a Task waits for,
 *   `cancelChecklist(ctx, { listId, reason })`. The area hears back through the events
 *   `tasks.task.completed.v1`, `tasks.task.waived.v1`, `tasks.task.cancelled.v1` and
 *   `tasks.taskList.completed.v1`.
 * - Life cycle (T1), for an area that resolves its own runs: `openChecklist(ctx, { definition,
 *   origin, anchors, subject, participants?, hidden? })` (due rules `{ anchor, rule }` or `{
 *   afterItem, rule }`), `addTasks`, `reschedule` with `dryRun` (and `previewReschedule`),
 *   `bindParticipant`, `waiveTask`, `cancelTask`, `completeOnBehalf`, `releaseChecklist`; evidence
 *   of kind `record` is checked by the module that registered the record kind
 *   (`registerRecordEvidence(kind, check)`, from composition only).
 * - Owners: `completeTask(ctx, { taskId, evidence? })` (send the version); a manager of tasks:
 *   `reassignTask`.
 * - Reads: `pendingTasks` and `pendingTaskCount` (a source of the Inbox), `completedTasks` (the Inbox's history), `checklist`,
 *   `checklistsOf` (an area's record), `taskDetail`, `searchTaskOwners`.
 *
 * Hidden: freezing the template version in the Checklist; owners from the approver vocabulary plus
 * process participants, with the template's fallback; deadlines as calendar rules relative to the
 * anchor, on the subject's calendar; dependencies between Tasks; required evidence checked by the
 * module that owns it (documents, questionnaire, acceptance); overdue computed when read in the
 * Checklist's zone, and the overdue notice through the scheduler; the review Task of a break-glass.
 *
 * Not offered: Tasks as approvals or as tickets, completion without the required evidence, editing
 * a published template version.
 */
export { EVIDENCE_KINDS, OWNER_RULE_KINDS, TASK_STATES, WAIVER_REASON_CLASSES, checkTemplate } from './domain/checklist';
export type {
  ChecklistDefinition, Evidence, EvidenceKind, EvidenceRequirement, Owner, OwnerRule, OwnerRuleKind, TaskItemDefinition, TaskDue, TaskState, TaskTemplateDefinition, TemplateProblem, WaiverReasonClass,
} from './domain/checklist';
export { LIST_STATES, OWNED_VIA } from './schema';
export type { ListState, OwnedVia, Participants } from './schema';
export { listTemplates, publishTemplateVersion } from './templates';
export type { PublishTemplateInput, TemplateVersionView, TemplateView } from './templates';
export { cancelChecklist, completeTask, instantiateChecklist, linkEvidence, reassignTask } from './checklists';
export type { ChecklistStatus, ChecklistSubject, CompleteInput, InstantiateInput, ReassignInput, TaskStatus } from './checklists';
export {
  addTasks, bindParticipant, cancelTask, completeOnBehalf, openChecklist, previewReschedule, releaseChecklist, reschedule, waiveTask,
} from './life-cycle';
export type {
  AddTasksInput, AnchorValue, BindParticipantInput, CompleteOnBehalfInput, OpenChecklistInput, RescheduleInput, RescheduleResult, TaskMove, WaiveInput,
} from './life-cycle';
export { registerRecordEvidence } from './ports';
export type { RecordEvidenceCheck, RecordEvidenceQuestion } from './ports';
export type { Holding, HoldingAction, HoldingsSourceDefinition, JourneyActionDefinition, JourneyActionReversal, JourneyActionStart, JourneyActionStatus } from './journey-contracts';
export { checklist, checklistsOf, completedTasks, openChecklistExists, pendingTaskCount, pendingTasks, searchTaskOwners, taskDetail } from './reads';
export type { ChecklistView, CompletedTaskView, DocumentChoice, OwnerView, PendingTaskView, TaskSummary, TaskView } from './reads';
export type { EvidenceCheck } from './evidence';
export { taskCancelled, taskCompleted, taskListCompleted, taskWaived } from './events';
export { checklistPage, taskAssignedType, taskOverdueType, taskPage } from './notices';
export { overdueWork } from './work';
export { taskKind, taskListKind, taskTemplateVersionKind } from './kinds';
export { BREAK_GLASS_TEMPLATE } from './break-glass';
export { registerTasks } from './registration';
export * as tasksInputs from './inputs';
