/**
 * The Survey screens' reads and commands. Exported by the group's entry (`./index.ts`); the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { BankItemView, SurveyListItem, SurveyTemplate, SurveyView } from './model';

export const CLIMATE_API = '/api/huvela/ui/climate';

export function useSurveys(): HuvelaQuery<readonly SurveyListItem[]> {
  return useHuvelaQuery<readonly SurveyListItem[]>(`${CLIMATE_API}/surveys`, { isEmpty: rows => rows.length === 0 });
}

export function useSurvey(surveyId: MaybeRefOrGetter<string>): HuvelaQuery<SurveyView> {
  return useHuvelaQuery<SurveyView>(() => `${CLIMATE_API}/surveys/${toValue(surveyId)}`);
}

export function useBankItems(): HuvelaQuery<readonly BankItemView[]> {
  return useHuvelaQuery<readonly BankItemView[]>(`${CLIMATE_API}/bank`, { isEmpty: rows => rows.length === 0 });
}

export function useSurveyTemplates(): HuvelaQuery<readonly SurveyTemplate[]> {
  return useHuvelaQuery<readonly SurveyTemplate[]>(`${CLIMATE_API}/templates`);
}

/** A command of the area on a path read when it runs, relative to the area's API. */
export function useClimateCommand<I, O>(method: 'POST' | 'PATCH', path: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<I, O>(method, () => `${CLIMATE_API}/${toValue(path)}`);
}
