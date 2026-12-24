/**
 * The composables of the payroll screens, so pages never write a path. `packageFileUrl` is the
 * route the package panel downloads a rendered package from.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type {
  EngagementRow, FindingsView, InputSetView, MappingRow, ProcessorCodeRow, RunBoardRow, RunDetail, RunKindRow, RunPackagesView, RunPersonView,
} from './types';

export const PAYROLL_API = '/api/huvela/ui/payroll';
const run = (id: MaybeRefOrGetter<string>, rest = '') => () => `${PAYROLL_API}/runs/${toValue(id)}${rest}`;

export function useRunBoard(filters: MaybeRefOrGetter<{ legalEntityId?: string; individual?: boolean; state?: string }>): HuvelaQuery<readonly RunBoardRow[]> {
  return useHuvelaQuery<readonly RunBoardRow[]>(`${PAYROLL_API}/runs`, {
    query: () => Object.fromEntries(Object.entries(toValue(filters)).filter(([, value]) => value !== undefined && value !== '' && value !== false)) as Record<string, string>,
    isEmpty: rows => rows.length === 0,
  });
}

export const useRunDetail = (id: MaybeRefOrGetter<string>): HuvelaQuery<RunDetail> => useHuvelaQuery<RunDetail>(run(id));
export const useInputSet = (id: MaybeRefOrGetter<string>): HuvelaQuery<InputSetView> => useHuvelaQuery<InputSetView>(run(id, '/inputs'), { isEmpty: view => view.people.length === 0 && view.outsideAccess === 0 });
export const useRunFindings = (id: MaybeRefOrGetter<string>): HuvelaQuery<FindingsView> => useHuvelaQuery<FindingsView>(run(id, '/findings'));
export const useRunPackages = (id: MaybeRefOrGetter<string>): HuvelaQuery<RunPackagesView> => useHuvelaQuery<RunPackagesView>(run(id, '/packages'));

export function useRunPerson(id: MaybeRefOrGetter<string>, relationshipId: MaybeRefOrGetter<string>): HuvelaQuery<RunPersonView> {
  return useHuvelaQuery<RunPersonView>(() => `${PAYROLL_API}/runs/${toValue(id)}/people/${toValue(relationshipId)}`);
}

export function useRunKinds(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<readonly RunKindRow[]> {
  return useHuvelaQuery<readonly RunKindRow[]>(`${PAYROLL_API}/kinds`, { query: () => (toValue(legalEntityId) ? { legalEntityId: toValue(legalEntityId) } : {}) });
}

export function useEngagements(): HuvelaQuery<readonly EngagementRow[]> {
  return useHuvelaQuery<readonly EngagementRow[]>(`${PAYROLL_API}/engagements`, { isEmpty: rows => rows.length === 0 });
}

export const useProcessorCodes = (engagementId: MaybeRefOrGetter<string>): HuvelaQuery<readonly ProcessorCodeRow[]> => useHuvelaQuery<readonly ProcessorCodeRow[]>(() => `${PAYROLL_API}/engagements/${toValue(engagementId)}/codes`, { enabled: () => !!toValue(engagementId) });

export function useInputMappings(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<readonly MappingRow[]> {
  return useHuvelaQuery<readonly MappingRow[]>(`${PAYROLL_API}/mappings`, { enabled: () => !!toValue(legalEntityId), query: () => ({ legalEntityId: toValue(legalEntityId) }), isEmpty: rows => rows.length === 0 });
}

/** The route a rendered package is downloaded from. */
export const packageFileUrl = (packageId: string): string => `${PAYROLL_API}/packages/${packageId}/file`;
