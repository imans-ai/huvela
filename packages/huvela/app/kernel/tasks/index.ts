/**
 * Client entry point of the `tasks` kernel module (ADR 0007). Never imports `server/` (ADR 0010);
 * the response types in `./forms` mirror the routes under `/api/huvela/ui/tasks/`.
 *
 * - Reads: `useMyTasks` (the Tasks the viewer can do now, for the Inbox), `useChecklist`, `useTask`,
 *   `useTaskTemplates`, `useTaskOwnerSearch`.
 * - Components: `TaskChecklist` (a Checklist with its Tasks, for an area's page to embed) and
 *   `TaskPanel` (a Task with its evidence, its completion and its reassignment).
 * - Words: `taskTitle`, `templateName`, `ownerRuleText`, `ownersText`, `taskBadge`.
 * - The Inbox: its Tasks are drawn in the reading pane by `InboxTaskPane` (the Task panel).
 */
import { inboxRenderers } from '../inbox';
import InboxTaskPane from './InboxTaskPane.vue';

export { useChecklist, useMyTasks, useTask, useTaskOwnerSearch, useTaskTemplates } from './queries';
export { TASK_STATES, dueRuleText, evidenceToSend, ownerRuleText, ownersText, progressPercent, taskBadge, taskTitle, templateName } from './forms';
export type {
  ChecklistView, DocumentChoice, Evidence, EvidenceKind, EvidenceRequirement, EvidenceState, ListState, OwnerRule, OwnerView, PendingTaskRow, TaskState,
  TaskStatus, TaskSummary, TaskView, TemplateItem, TemplateRow,
} from './forms';
export { default as TaskChecklist } from './TaskChecklist.vue';
export { default as TaskPanel } from './TaskPanel.vue';

inboxRenderers.register({ source: 'tasks.pending_tasks', pane: InboxTaskPane });
