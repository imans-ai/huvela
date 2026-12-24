/**
 * The composables of the `requirements/completeness` client group, so the list, the section and
 * the flags never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { Exemption, PersonCompleteness, TeamFlag } from './types';

const BASE = '/api/huvela/ui/people';

/** What is missing in a Person's record for a purpose (default `confirmation`); the viewer's own when `personId` is `null`. */
export function useCompleteness(personId: MaybeRefOrGetter<string | null>, purpose: MaybeRefOrGetter<string | null> = null): HuvelaQuery<PersonCompleteness> {
  return useHuvelaQuery<PersonCompleteness>(() => (toValue(personId) ? `${BASE}/persons/${toValue(personId)}/completeness` : `${BASE}/me/completeness`), {
    query: () => (toValue(purpose) ? { purpose: toValue(purpose)! } : {}),
    isEmpty: data => data.relationships.every(item => item.findings.length === 0 && item.exemptions.length === 0),
  });
}

/** For "My team": how many findings block and warn for each report (counts only). */
export function useTeamCompleteness(): HuvelaQuery<readonly TeamFlag[]> {
  return useHuvelaQuery<readonly TeamFlag[]>(`${BASE}/team/completeness`, {
    isEmpty: flags => flags.length === 0,
  });
}

export interface ExemptPayload {
  readonly requirementKey: string;
  readonly purpose: string;
  readonly reason: string;
  readonly followUpBy: string;
}

/** Exempts a relationship from one requirement for one purpose (HR). */
export function useExemptRequirement(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<ExemptPayload, Exemption> {
  return useHuvelaCommand<ExemptPayload, Exemption>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/exemptions`);
}

/** Lifts an exemption (send its version). */
export function useLiftExemption(exemptionId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, Exemption> {
  return useHuvelaCommand<{ reason: string }, Exemption>('POST', () => `${BASE}/exemptions/${toValue(exemptionId)}/lift`);
}
