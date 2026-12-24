/**
 * The results screens' reads and commands. Exported by the group's entry (`./index.ts`); the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import { CLIMATE_API, useClimateCommand } from '../surveys/queries';
import type { ResultsFile, RoundResultsView, SeriesTrendView, SharedResultView, SharingStage, TeamRoundView } from './model';

export function useRoundResults(roundId: MaybeRefOrGetter<string>, view: MaybeRefOrGetter<string | null>): HuvelaQuery<RoundResultsView> {
  return useHuvelaQuery<RoundResultsView>(() => `${CLIMATE_API}/rounds/${toValue(roundId)}/results`, {
    query: () => {
      const chosen = toValue(view);
      return chosen ? { view: chosen } : undefined;
    },
  });
}

export function useSeriesTrend(seriesId: MaybeRefOrGetter<string>): HuvelaQuery<SeriesTrendView> {
  return useHuvelaQuery<SeriesTrendView>(() => `${CLIMATE_API}/series/${toValue(seriesId)}/trend`, { isEmpty: trend => trend.rounds.length < 2 });
}

export function useTeamResults(): HuvelaQuery<readonly TeamRoundView[]> {
  return useHuvelaQuery<readonly TeamRoundView[]>(`${CLIMATE_API}/team/results`, { isEmpty: rounds => rounds.length === 0 });
}

export function useMySharedResults(): HuvelaQuery<readonly SharedResultView[]> {
  return useHuvelaQuery<readonly SharedResultView[]>(`${CLIMATE_API}/shared-results`, { isEmpty: rounds => rounds.length === 0 });
}

export function useAdvanceSharing(roundId: MaybeRefOrGetter<string>) {
  return useClimateCommand<{ stage: SharingStage }, { roundId: string; stage: SharingStage; version: number }>('POST', () => `rounds/${toValue(roundId)}/sharing`);
}

export function useExportResults(roundId: MaybeRefOrGetter<string>) {
  return useClimateCommand<Record<string, never>, ResultsFile>('POST', () => `rounds/${toValue(roundId)}/export`);
}
