/**
 * The Round screens' reads and commands. Exported by the group's entry (`./index.ts`); the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import { CLIMATE_API } from '../surveys/queries';
import type { LocalizedText } from '../surveys/model';
import type { Invitation, RoundView, SeriesView } from './model';

export function useRound(roundId: MaybeRefOrGetter<string>): HuvelaQuery<RoundView> {
  return useHuvelaQuery<RoundView>(() => `${CLIMATE_API}/rounds/${toValue(roundId)}`);
}

export function useComparisonRounds() {
  return useHuvelaQuery<readonly { roundId: string; title: LocalizedText; closedAt: string }[]>(`${CLIMATE_API}/rounds/comparisons`);
}

export function useMyInvitations(): HuvelaQuery<readonly Invitation[]> {
  return useHuvelaQuery<readonly Invitation[]>(`${CLIMATE_API}/invitations`, { isEmpty: rows => rows.length === 0 });
}

export function useSurveySeries(surveyId: MaybeRefOrGetter<string>): HuvelaQuery<readonly SeriesView[]> {
  return useHuvelaQuery<readonly SeriesView[]>(() => `${CLIMATE_API}/surveys/${toValue(surveyId)}/series`);
}
