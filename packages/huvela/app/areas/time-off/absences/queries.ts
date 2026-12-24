/**
 * The composables of the `absences` client group: one per read and one per command of its routes,
 * so the tab, the pages and the forms never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AbsenceDetail, AbsenceListView, AbsencePreview, AbsenceResult, RecordPayload } from './types';

const BASE = '/api/huvela/ui/time-off';

export interface AbsenceListFilters {
  readonly legalEntityId?: string | null;
  readonly state?: 'live' | 'reported' | 'cancelled' | 'all' | null;
  readonly when?: 'current' | 'upcoming' | 'past' | null;
}

/** Every absence the viewer may see, filtered. */
export function useAbsences(filters: MaybeRefOrGetter<AbsenceListFilters> = {}): HuvelaQuery<AbsenceListView> {
  return useHuvelaQuery<AbsenceListView>(`${BASE}/absences`, {
    query: () => {
      const value = toValue(filters);
      const query: Record<string, string> = {};
      if (value.legalEntityId) query.legalEntityId = value.legalEntityId;
      if (value.state) query.state = value.state;
      if (value.when) query.when = value.when;
      return query as QueryParams;
    },
    isEmpty: data => data.items.length === 0,
  });
}

/** A Person's absences the viewer may see (the Person Record tab). */
export function usePersonAbsences(personId: MaybeRefOrGetter<string>): HuvelaQuery<AbsenceListView> {
  return useHuvelaQuery<AbsenceListView>(() => `${BASE}/persons/${toValue(personId)}/absences`, {
    isEmpty: data => data.items.length === 0,
  });
}

/** One absence with its segments, history and the closed periods it lies in. */
export function useAbsence(absenceId: MaybeRefOrGetter<string>): HuvelaQuery<AbsenceDetail> {
  return useHuvelaQuery<AbsenceDetail>(() => `${BASE}/absences/${toValue(absenceId)}`);
}

export function useRecordAbsence(): HuvelaCommand<RecordPayload, AbsenceResult> {
  return useHuvelaCommand<RecordPayload, AbsenceResult>('POST', `${BASE}/absences`);
}

export function usePreviewAbsence(): HuvelaCommand<Readonly<Record<string, unknown>> & { readonly action: string }, AbsencePreview> {
  return useHuvelaCommand<Readonly<Record<string, unknown>> & { readonly action: string }, AbsencePreview>('POST', `${BASE}/absences/preview`);
}

/** A command on one absence: `change`, `interrupt`, `correct` or `cancel`. */
export function useAbsenceAction(absenceId: MaybeRefOrGetter<string>, action: MaybeRefOrGetter<'change' | 'interrupt' | 'correct' | 'cancel'>): HuvelaCommand<Readonly<Record<string, unknown>>, AbsenceResult> {
  return useHuvelaCommand<Readonly<Record<string, unknown>>, AbsenceResult>('POST', () => `${BASE}/absences/${toValue(absenceId)}/${toValue(action)}`);
}
