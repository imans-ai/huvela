/**
 * The openings group's reads and commands for the screens: one composable per route.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type { OpeningDetail, OpeningResult, OpeningSummary, PersonChoice, RecruitingWorklist, RequirementFinding } from './types';

const BASE = '/api/huvela/ui/recruiting';

export function useOpenings(filters: MaybeRefOrGetter<{ state?: string; search?: string }> = {}) {
  return useHuvelaQuery<OpeningSummary[]>(`${BASE}/openings`, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

export function useOpening(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<OpeningDetail>(() => `${BASE}/openings/${toValue(id)}`);
}

export function useMyOpenings() {
  return useHuvelaQuery<OpeningSummary[]>(`${BASE}/openings/mine`, { isEmpty: rows => rows.length === 0 });
}

export function useRecruitingWorklist() {
  return useHuvelaQuery<RecruitingWorklist>(`${BASE}/worklist`, {
    isEmpty: list => list.myOpenings.length === 0 && list.filled.length === 0 && list.toAuthorise.length === 0 && list.validityEnding.length === 0,
  });
}

/** Persons whose names match, for the team pickers (at least two letters). */
export function usePersonSearch() {
  const fetcher = useScreensFetch();
  return async (search: string): Promise<readonly PersonChoice[]> => {
    if (search.trim().length < 2) return [];
    return await fetcher(`${BASE}/team-candidates`, { query: { search } }) as readonly PersonChoice[];
  };
}

/** Every Opening command the screens send, by route; `id` names the Opening the record commands act on. */
export function useOpeningCommands(id: MaybeRefOrGetter<string> = '') {
  const of = (action: string) => () => `${BASE}/openings/${toValue(id)}/${action}`;
  return {
    open: useHuvelaCommand<Record<string, unknown>, OpeningResult>('POST', `${BASE}/openings`),
    team: useHuvelaCommand<{ members: readonly { personId: string; role: string; lead: boolean }[] }, OpeningResult>('POST', of('team')),
    stages: useHuvelaCommand<{ stages: readonly Record<string, unknown>[] }, OpeningResult>('POST', of('stages')),
    criteria: useHuvelaCommand<{ criteria: readonly Record<string, unknown>[] }, OpeningResult & { warnings: readonly RequirementFinding[] }>('POST', of('criteria')),
    pause: useHuvelaCommand<{ reason: string }, OpeningResult>('POST', of('pause')),
    resume: useHuvelaCommand<Record<string, never>, OpeningResult>('POST', of('resume')),
    close: useHuvelaCommand<{ reason: string }, OpeningResult>('POST', of('close')),
    cancel: useHuvelaCommand<{ reason: string }, OpeningResult>('POST', of('cancel')),
  };
}

/** The badge colour of an Opening's state, always shown with its label. */
export function openingStateColor(state: OpeningSummary['state']): 'neutral' | 'info' | 'warning' | 'success' | 'error' {
  if (state === 'open') return 'success';
  if (state === 'paused') return 'warning';
  if (state === 'cancelled') return 'error';
  return 'neutral';
}
