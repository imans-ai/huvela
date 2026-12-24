/**
 * The composables of the `identity/dependants` client group: one per read and one per command of
 * its routes, so tabs and sections never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { Dependant, DependantResultPayload, Dependants, DesignationPayload, DesignationResult } from './payloads';

const BASE = '/api/huvela/ui/people';

export function useDependants(personId: MaybeRefOrGetter<string>): HuvelaQuery<Dependants> {
  return useHuvelaQuery<Dependants>(() => `${BASE}/persons/${toValue(personId)}/dependants`, { isEmpty: data => data.items.length === 0 });
}

export function useMyDependants(): HuvelaQuery<Dependants> {
  return useHuvelaQuery<Dependants>(`${BASE}/me/dependants`, { isEmpty: data => data.items.length === 0 });
}

export function useSaveDependant(personId: MaybeRefOrGetter<string>): HuvelaCommand<DependantResultPayload, Dependant> {
  return useHuvelaCommand<DependantResultPayload, Dependant>('POST', () => `${BASE}/persons/${toValue(personId)}/dependants`);
}

export function useProposeDependant(): HuvelaCommand<DependantResultPayload, Dependant> {
  return useHuvelaCommand<DependantResultPayload, Dependant>('POST', `${BASE}/me/dependants`);
}

export function useWithdrawDependant(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, Dependant> {
  return useHuvelaCommand<Record<string, never>, Dependant>('POST', () => `${BASE}/me/dependants/${toValue(id)}/withdraw`);
}

export function useDisposeDependant(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, { id: string; disposed: true }> {
  return useHuvelaCommand<{ reason: string }, { id: string; disposed: true }>('POST', () => `${BASE}/dependants/${toValue(id)}/dispose`);
}

export function useDesignate(): HuvelaCommand<DesignationPayload, DesignationResult> {
  return useHuvelaCommand<DesignationPayload, DesignationResult>('POST', `${BASE}/designations`);
}

export function useProposeDesignation(): HuvelaCommand<DesignationPayload, DesignationResult> {
  return useHuvelaCommand<DesignationPayload, DesignationResult>('POST', `${BASE}/me/designations`);
}

export function useWithdrawDesignation(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, DesignationResult> {
  return useHuvelaCommand<Record<string, never>, DesignationResult>('POST', () => `${BASE}/me/designations/${toValue(id)}/withdraw`);
}

export function useEndDesignation(id: MaybeRefOrGetter<string>): HuvelaCommand<{ on: string; reason: string | null }, DesignationResult> {
  return useHuvelaCommand<{ on: string; reason: string | null }, DesignationResult>('POST', () => `${BASE}/designations/${toValue(id)}/end`);
}

export function useCancelDesignation(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, DesignationResult> {
  return useHuvelaCommand<{ reason: string }, DesignationResult>('POST', () => `${BASE}/designations/${toValue(id)}/cancel`);
}
