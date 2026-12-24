import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';
import type { GroupLabel } from '../results/model';
import type { LocalizedText } from '../surveys/model';
import { CLIMATE_API, useClimateCommand } from '../surveys/queries';

type Visibility = 'owners' | 'group' | 'organization';
export const OUTCOMES = ['improved', 'no_change', 'worse', 'not_measurable'] as const;
type Outcome = typeof OUTCOMES[number];

interface Source {
  roundId: string;
  cellKey: string;
  kind: 'theme' | 'item';
  key: string;
}

interface SourceChoice {
  cellKey: string;
  group: boolean;
  labels: readonly GroupLabel[];
  metrics: readonly (Pick<Source, 'kind' | 'key'> & { label: LocalizedText })[];
}

interface Finding {
  heard: string;
  objective: string;
  willDo: string;
  visibility: Visibility;
  source: (Source & { href: string }) | null;
  outcome: Outcome | null;
  version: number;
  ownerLeft: boolean;
  comparison: { roundId: string; before: number; after: number; delta: { points: number; small: boolean } } | null;
  canRecord: boolean;
}

interface PublishedPlan {
  id: string;
  title: string;
  heard: string;
  willDo: string;
  reason: string | null;
  state: 'active' | 'completed' | 'not_pursued';
}

export function usePlanSources(roundId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<readonly SourceChoice[]>(() => `${CLIMATE_API}/rounds/${toValue(roundId)}/plan-sources`);
}

export function useSaveClimatePlan() {
  return useClimateCommand<{
    source: Source; title: string; heard: string; objective: string; willDo: string; dueOn: string; visibility: Visibility;
  }, { planId: string }>('POST', 'plans');
}

export function useClimatePlan(planId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<{ finding: Finding | null }>(() => `${CLIMATE_API}/plans/${toValue(planId)}`);
}

export function useRecordOutcome(planId: MaybeRefOrGetter<string>) {
  return useClimateCommand<{ outcome: Outcome }, { version: number }>('POST', () => `plans/${toValue(planId)}/outcome`);
}

export function useMyPlans() {
  return useHuvelaQuery<readonly PublishedPlan[]>(`${CLIMATE_API}/plans/mine`);
}
