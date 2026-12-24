/**
 * The competencies area's reads. Exported by the client entry (`./index.ts`); the components of this
 * folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../kernel/screens';
import type { CompetencyDetail, Library, PersonStanding, Profile, ResolvedProfile, ScaleFamily, StandingHistoryEntry } from './model';

const BASE = '/api/huvela/ui/competencies';

/** The library, retired competencies included when asked. */
export function useCompetencyLibrary(filter: MaybeRefOrGetter<{ includeRetired?: boolean }> = {}): HuvelaQuery<Library> {
  return useHuvelaQuery<Library>(BASE, {
    query: () => ({ includeRetired: toValue(filter).includeRetired ? 'true' : undefined }),
    isEmpty: library => library.competencies.length === 0,
  });
}

/** One competency with its versions; `version` shows an older one. */
export function useCompetency(id: MaybeRefOrGetter<string>, version: MaybeRefOrGetter<number | null> = null): HuvelaQuery<CompetencyDetail> {
  return useHuvelaQuery<CompetencyDetail>(() => `${BASE}/${toValue(id)}`, { query: () => ({ version: toValue(version) ?? undefined }) });
}

/** Every Proficiency Scale family with its versions. */
export function useProficiencyScales(): HuvelaQuery<readonly ScaleFamily[]> {
  return useHuvelaQuery<readonly ScaleFamily[]>(`${BASE}/scales`, { isEmpty: families => families.length === 0 });
}

/** Every profile on a date (today when empty). */
export function useCompetencyProfiles(on: MaybeRefOrGetter<string> = ''): HuvelaQuery<readonly Profile[]> {
  return useHuvelaQuery<readonly Profile[]>(`${BASE}/profiles`, {
    query: () => ({ on: toValue(on) || undefined }),
    isEmpty: rows => rows.length === 0,
  });
}

/** The profile a Job expects on a date, with leadership when asked. */
export function useJobProfile(scope: MaybeRefOrGetter<{ jobId: string; on?: string; leads?: boolean }>): HuvelaQuery<ResolvedProfile> {
  return useHuvelaQuery<ResolvedProfile>(`${BASE}/job-profile`, {
    query: () => {
      const value = toValue(scope);
      return { jobId: value.jobId, on: value.on || undefined, leads: value.leads ? 'true' : undefined };
    },
    isEmpty: profile => profile.entries.length === 0,
  });
}

/** The Competency Standing of each relationship of a Person the viewer may see. */
export function usePersonStanding(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonStanding> {
  return useHuvelaQuery<PersonStanding>(`${BASE}/standing`, {
    query: () => ({ personId: toValue(personId) }),
    isEmpty: standing => standing.relationships.every(relationship => relationship.standing.entries.length === 0),
  });
}

/** The assessed levels of one competency of a relationship over time. */
export function useStandingHistory(scope: MaybeRefOrGetter<{ relationshipId: string; competencyId: string }>): HuvelaQuery<readonly StandingHistoryEntry[]> {
  return useHuvelaQuery<readonly StandingHistoryEntry[]>(`${BASE}/standing-history`, {
    query: () => ({ ...toValue(scope) }),
    isEmpty: rows => rows.length === 0,
  });
}
