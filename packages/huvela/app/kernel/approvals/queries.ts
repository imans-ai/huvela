/**
 * The approvals module's composables: its reads and the small actions its pages offer. Exported by
 * the module's client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, type ListFilterSpec, type ListFilters, type ListPage, type ListReadState, useHuvelaList, useHuvelaQuery } from '../screens';
import type { AwayRow, CaseCounts, CaseRow, CaseTrail, MyAwayResponse, PendingApprovalRow, PersonMatch, RequestTypeRoutes, SubstituteRow } from './forms';

const BASE = '/api/huvela/ui/approvals';

/** The approval steps waiting for the viewer: as approver, or as Substitute today. */
export function useMyApprovals(): HuvelaQuery<readonly PendingApprovalRow[]> {
  return useHuvelaQuery<readonly PendingApprovalRow[]>(`${BASE}/mine`, { isEmpty: rows => rows.length === 0 });
}

/** One case with its trail and what the viewer may do. */
export function useCaseTrail(caseId: MaybeRefOrGetter<string>): HuvelaQuery<CaseTrail> {
  return useHuvelaQuery<CaseTrail>(() => `${BASE}/cases/${toValue(caseId)}`);
}

/** The filters of the cases list: states or segments (waiting for a decision by default), Request Types and the day opened. */
export const CASE_LIST_FILTERS = {
  state: { kind: 'values' },
  requestType: { kind: 'values', param: 'type' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const CASE_LIST_DEFAULTS: Partial<ListFilters<typeof CASE_LIST_FILTERS>> = { state: ['pending'] };

/** One page of the Organization's cases for its list state (a manager of approvals); the search matches the requester. */
export function useCases(list: ListReadState): HuvelaQuery<ListPage<CaseRow>> {
  return useHuvelaList<ListPage<CaseRow>>(`${BASE}/cases`, list);
}

/** The Organization's cases counted by segment (a manager of approvals), for the cases page's bar. */
export function useCaseCounts(): HuvelaQuery<CaseCounts> {
  return useHuvelaQuery<CaseCounts>(`${BASE}/cases/counts`);
}

/** Every Request Type with its default route and its Route Variants. */
export function useRoutes(): HuvelaQuery<readonly RequestTypeRoutes[]> {
  return useHuvelaQuery<readonly RequestTypeRoutes[]>(`${BASE}/routes`, { isEmpty: rows => rows.length === 0 });
}

/** The filters of the Substitutes list: states (scheduled or in force by default), Request Types and a period they overlap. */
export const SUBSTITUTE_FILTERS = {
  state: { kind: 'values' },
  requestType: { kind: 'values', param: 'type' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const SUBSTITUTE_DEFAULTS: Partial<ListFilters<typeof SUBSTITUTE_FILTERS>> = { state: ['scheduled', 'in_force'] };
export const SUBSTITUTE_STATES = ['scheduled', 'in_force', 'past', 'ended'] as const;

/** One page of the viewer's Substitutes (every one for a manager of approvals); the search matches both names and the reason. */
export function useSubstitutes(list: ListReadState): HuvelaQuery<ListPage<SubstituteRow>> {
  return useHuvelaList<ListPage<SubstituteRow>>(`${BASE}/substitutes`, list);
}

/** The viewer's scheduled or in-force away period (empty when there is none). */
export function useMyAway(): HuvelaQuery<AwayRow | null> {
  return useHuvelaQuery<MyAwayResponse, AwayRow | null>(`${BASE}/away`, {
    select: response => response.away,
    isEmpty: away => away === null,
  });
}

/** People matching a name (two letters at least). */
export function useApproverSearch(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<readonly PersonMatch[]>(`${BASE}/people`, {
    query: () => ({ text: toValue(text).trim() }),
    isEmpty: rows => rows.length === 0,
  });
}
