/**
 * The tasks module's composables: its reads. Exported by the module's client entry (`./index.ts`);
 * the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../screens';
import type { ChecklistView, PendingTaskRow, PersonMatch, TaskView, TemplateRow } from './forms';

const BASE = '/api/huvela/ui/tasks';

/** The Tasks the viewer can do now (a source of the Inbox). */
export function useMyTasks(): HuvelaQuery<readonly PendingTaskRow[]> {
  return useHuvelaQuery<readonly PendingTaskRow[]>(`${BASE}/mine`, { isEmpty: rows => rows.length === 0 });
}

/** One Checklist with its Tasks. */
export function useChecklist(listId: MaybeRefOrGetter<string>): HuvelaQuery<ChecklistView> {
  return useHuvelaQuery<ChecklistView>(() => `${BASE}/lists/${toValue(listId)}`);
}

/** One Task with its evidence and its Checklist. */
export function useTask(taskId: MaybeRefOrGetter<string>): HuvelaQuery<TaskView> {
  return useHuvelaQuery<TaskView>(() => `${BASE}/${toValue(taskId)}`);
}

/** Every Task Template with its versions. */
export function useTaskTemplates(): HuvelaQuery<readonly TemplateRow[]> {
  return useHuvelaQuery<readonly TemplateRow[]>(`${BASE}/templates`, { isEmpty: rows => rows.length === 0 });
}

/** People matching a name (two letters at least), for reassigning a Task. */
export function useTaskOwnerSearch(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<readonly PersonMatch[]>(`${BASE}/people`, {
    query: () => ({ text: toValue(text).trim() }),
    isEmpty: rows => rows.length === 0,
  });
}
