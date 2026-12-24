/**
 * The reads of operation group `observations`. Exported by the group's client entry
 * (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type { JobComparison, MyCompetencies, PersonObservations, TeamMatrix } from './model';

export const BASE = '/api/huvela/ui/competencies';

/** The signed-in person's standing, Observations and Reference Person labels. */
export function useMyCompetencies(): HuvelaQuery<MyCompetencies> {
  return useHuvelaQuery<MyCompetencies>(`${BASE}/mine`, {
    isEmpty: mine => mine.relationships.every(relationship => relationship.standing.entries.length === 0) && mine.observations.observations.length === 0,
  });
}

/** A Person's Observations and labels the viewer may read. */
export function usePersonObservations(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonObservations> {
  return useHuvelaQuery<PersonObservations>(`${BASE}/observations`, {
    query: () => ({ personId: toValue(personId) }),
    isEmpty: view => view.observations.length === 0 && view.references.length === 0 && !view.hidden,
  });
}

/** The viewer's current reports against knowledge and skill competencies; empty when they manage nobody. */
export function useTeamMatrix(filter: MaybeRefOrGetter<{ group?: string }> = {}): HuvelaQuery<TeamMatrix> {
  return useHuvelaQuery<TeamMatrix>(`${BASE}/team-matrix`, {
    query: () => ({ group: toValue(filter).group || undefined }),
    isEmpty: matrix => matrix.rows.length === 0,
  });
}

/** A relationship's standing against another Job's profile; mounted once a Job is chosen. */
export function useJobComparison(scope: MaybeRefOrGetter<{ relationshipId: string; targetJobId: string; leads?: boolean }>): HuvelaQuery<JobComparison> {
  return useHuvelaQuery<JobComparison>(`${BASE}/compare`, {
    query: () => {
      const value = toValue(scope);
      return { relationshipId: value.relationshipId, targetJobId: value.targetJobId, leads: value.leads ? 'true' : undefined };
    },
    isEmpty: comparison => comparison.entries.length === 0,
  });
}
