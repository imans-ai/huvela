/**
 * The register's composables for the screens: the worklist with its filters, one Obligation, a
 * Person's obligations, and the commands on one Obligation. Exported by the group's client entry
 * (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { type ObligationChange, type ObligationDetail, type ObligationRow, type WorklistFilters, worklistQuery } from './types';

const BASE = '/api/huvela/ui/obligations';

/** The worklist for the filters, by due date; empty when nothing matches. */
export function useObligations(filters: MaybeRefOrGetter<WorklistFilters>): HuvelaQuery<readonly ObligationRow[]> {
  return useHuvelaQuery<readonly ObligationRow[]>(BASE, {
    query: () => worklistQuery(toValue(filters)),
  });
}

/** One Obligation with its due-date explanation and attempts. */
export function useObligation(id: MaybeRefOrGetter<string>): HuvelaQuery<ObligationDetail> {
  return useHuvelaQuery<ObligationDetail>(() => `${BASE}/${toValue(id)}`);
}

/** A Person's obligations, live and closed, latest due first. */
export function usePersonObligations(personId: MaybeRefOrGetter<string>): HuvelaQuery<readonly ObligationRow[]> {
  return useHuvelaQuery<readonly ObligationRow[]>(() => `${BASE}/persons/${toValue(personId)}`, { isEmpty: rows => rows.length === 0 });
}

/** The commands on one Obligation, each sent with the version last read. */
export function useObligationCommands(id: MaybeRefOrGetter<string>) {
  return {
    recordAttempt: useHuvelaCommand<Record<string, unknown>, ObligationChange>('POST', () => `${BASE}/${toValue(id)}/attempts`),
    notApplicable: useHuvelaCommand<{ reason: string }, ObligationChange>('POST', () => `${BASE}/${toValue(id)}/not-applicable`),
    waive: useHuvelaCommand<{ reason: string }, ObligationChange>('POST', () => `${BASE}/${toValue(id)}/waive`),
    decide: useHuvelaCommand<{ decision: 'keep' | 'lapse'; reason: string }, ObligationChange>('POST', () => `${BASE}/${toValue(id)}/reversal`),
  };
}
