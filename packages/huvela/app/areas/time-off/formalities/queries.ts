/**
 * The composables of the `formalities` client group.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { Formality, FormalityWorklist } from './types';

const BASE = '/api/huvela/ui/time-off/formalities';

export interface CompleteFormalityPayload {
  readonly evidenceReference?: string | null;
  readonly evidence?: { readonly name: string; readonly content: string } | null;
  readonly note?: string | null;
}

/** The Formalities of one absence. */
export function useAbsenceFormalities(absenceId: MaybeRefOrGetter<string>): HuvelaQuery<readonly Formality[]> {
  return useHuvelaQuery<readonly Formality[]>(() => `${BASE}/absences/${toValue(absenceId)}`, { isEmpty: data => data.length === 0 });
}

/** The Formalities still to do in the viewer's population. */
export function useFormalityWorklist(timing: MaybeRefOrGetter<'overdue' | 'due_soon' | 'open'>): HuvelaQuery<FormalityWorklist> {
  return useHuvelaQuery<FormalityWorklist>(BASE, { query: () => ({ timing: toValue(timing) }), isEmpty: data => data.items.length === 0 });
}

/** Records a step done outside Huvela, with evidence. */
export function useCompleteFormality(formalityId: MaybeRefOrGetter<string>): HuvelaCommand<CompleteFormalityPayload, { id: string }> {
  return useHuvelaCommand<CompleteFormalityPayload, { id: string }>('POST', () => `${BASE}/${toValue(formalityId)}/complete`);
}

/** Waives a step, with the reason. */
export function useWaiveFormality(formalityId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, { id: string }> {
  return useHuvelaCommand<{ reason: string }, { id: string }>('POST', () => `${BASE}/${toValue(formalityId)}/waive`);
}
