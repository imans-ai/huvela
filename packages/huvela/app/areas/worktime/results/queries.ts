/**
 * The `results` group's reads and its one command, as screens use them
 * (`app/kernel/screens/README.md`). Each lens has its own routes: the worker's (`me/*`), the
 * manager's (`team/*`) and the time specialist's.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AttentionRow, DayView, StatementView, TeamBoardView } from './types';

const BASE = '/api/huvela/ui/worktime';

/** Who looks at a day: the worker, their manager, or a time specialist. */
export type Lens = 'me' | 'team' | 'time';

const DAY_ROUTE: Readonly<Record<Lens, string>> = { me: `${BASE}/me/day`, team: `${BASE}/team/day`, time: `${BASE}/day` };

/** One day through a lens (the worker's own when `relationshipId` is left out); a relationship out of the viewer's reach is not found. */
export function useDay(lens: Lens, date: MaybeRefOrGetter<string>, relationshipId: MaybeRefOrGetter<string | null | undefined> = undefined) {
  return useHuvelaQuery<DayView>(DAY_ROUTE[lens], {
    query: () => ({ date: toValue(date), relationshipId: toValue(relationshipId) ?? undefined }),
  });
}

/** The worker's days that need attention. */
export function useMyAttention() {
  return useHuvelaQuery<AttentionRow[]>(`${BASE}/me/attention`, { isEmpty: rows => rows.length === 0 });
}

/** The manager's board for today. */
export function useTeamBoard() {
  return useHuvelaQuery<TeamBoardView>(`${BASE}/team/board`);
}

/** The current reports' days that need attention. */
export function useTeamAttention(filters: MaybeRefOrGetter<{ from?: string; to?: string; kinds?: string }> = {}) {
  return useHuvelaQuery<AttentionRow[]>(`${BASE}/team/attention`, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

/** Findings across the specialist's population. */
export function useExceptions(filters: MaybeRefOrGetter<{ from?: string; to?: string; kinds?: string; legalEntityId?: string }> = {}) {
  return useHuvelaQuery<AttentionRow[]>(`${BASE}/exceptions`, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

/** The provisional statement of a calendar month: the worker's own, or a current report's for their manager. */
export function useStatement(lens: 'me' | 'team', month: MaybeRefOrGetter<string>, relationshipId: MaybeRefOrGetter<string | null | undefined> = undefined) {
  return useHuvelaQuery<StatementView>(lens === 'me' ? `${BASE}/me/statement` : `${BASE}/team/statement`, {
    query: () => ({ month: toValue(month), relationshipId: toValue(relationshipId) ?? undefined }),
    isEmpty: view => view.days.length === 0,
  });
}

export interface AcknowledgeInput {
  relationshipId: string;
  items: { date: string; kind: string; anchor: string; fingerprint: string }[];
  note?: string | null;
}

/** Acknowledges findings of one relationship: as the manager (`team`) or a time specialist (`time`). */
export function useAcknowledge(as: 'team' | 'time') {
  return useHuvelaCommand<AcknowledgeInput, { acknowledged: number }>('POST', as === 'team' ? `${BASE}/team/findings/acknowledge` : `${BASE}/findings/acknowledge`);
}
