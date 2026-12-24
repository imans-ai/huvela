/**
 * The group's reads as screen queries (`app/kernel/screens/README.md`). Each mirrors one route; the
 * lens is the route's, never a parameter.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type { BoardView, Lens, MyVacation, ProgrammingDetail, RisksView, VacationOf, Worklist } from './types';

const BASE = '/api/huvela/ui/time-off/vacation';

/** The route prefix of a lens: `me`, `team` or HR's. */
export const lensBase = (lens: Lens) => (lens === 'self' ? `${BASE}/me` : lens === 'team' ? `${BASE}/team` : BASE);

export function useMyVacation(): HuvelaQuery<MyVacation> {
  return useHuvelaQuery<MyVacation>(`${BASE}/me`, {
    isEmpty: data => data.linked && data.relationships.length === 0,
  });
}

/**
 * Reads one person's vacation on demand (when HR or a manager opens the form from a list), so that
 * nothing is fetched before a person is chosen. `null` when the read fails.
 */
export function useVacationOf(lens: Exclude<Lens, 'self'>): (relationshipId: string) => Promise<VacationOf | null> {
  const fetcher = useScreensFetch();
  return async (relationshipId) => {
    try {
      return await fetcher(`${lensBase(lens)}/relationships/${relationshipId}`) as VacationOf;
    }
    catch {
      return null;
    }
  };
}

export function useProgrammingDetail(id: MaybeRefOrGetter<string>, lens: Lens): HuvelaQuery<ProgrammingDetail> {
  return useHuvelaQuery<ProgrammingDetail>(() => `${lensBase(lens)}/programmings/${toValue(id)}`);
}

export function useProgrammingWorklist(legalEntityId: MaybeRefOrGetter<string | null>, server = true): HuvelaQuery<Worklist> {
  return useHuvelaQuery<Worklist>(`${BASE}/worklist`, {
    query: () => ({ legalEntityId: toValue(legalEntityId) ?? undefined }),
    server,
    isEmpty: data => data.toProgram.length + data.awaitingAcceptance.length + data.noticeToIssue.length + data.pending.length === 0,
  });
}

export function useVacationRisks(scope: MaybeRefOrGetter<{ legalEntityId?: string | null; unitId?: string | null }>, lens: Exclude<Lens, 'self'>, server = true): HuvelaQuery<RisksView> {
  return useHuvelaQuery<RisksView>(`${lensBase(lens)}/risks`, {
    query: () => ({ legalEntityId: toValue(scope).legalEntityId ?? undefined, unitId: toValue(scope).unitId ?? undefined }),
    server,
    isEmpty: data => data.items.length === 0,
  });
}

export function useProgrammingBoard(input: MaybeRefOrGetter<{ legalEntityId?: string | null; unitId?: string | null; from: string; to: string }>): HuvelaQuery<BoardView> {
  return useHuvelaQuery<BoardView>(`${BASE}/board`, {
    query: () => {
      const value = toValue(input);
      return { legalEntityId: value.legalEntityId ?? undefined, unitId: value.unitId ?? undefined, from: value.from, to: value.to };
    },
    isEmpty: data => data.rows.length === 0,
  });
}
