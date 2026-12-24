/** The `closing` group's reads and commands, as screens use them. */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { CalendarView, CloseOutcome, ComputedState, ImpactItem, MyStatementItem, MyStatementView, PeriodProgress, PeriodView, PipelineSegment, SheetDetail, SheetSummary } from './types';

const BASE = '/api/huvela/ui/worktime';

export function useClosingProgress(periodId: MaybeRefOrGetter<string | undefined>) {
  return useHuvelaQuery<PeriodProgress>(`${BASE}/closing/progress`, { query: () => ({ timePeriodId: toValue(periodId) }), isEmpty: data => data.period === null });
}

export function useTimeSheets(lens: 'team' | 'time', filters: MaybeRefOrGetter<{ timePeriodId?: string; state?: ComputedState | PipelineSegment; establishmentId?: string }>) {
  return useHuvelaQuery<{ period: PeriodView | null; sheets: SheetSummary[] }>(lens === 'team' ? `${BASE}/team/sheets` : `${BASE}/sheets`, {
    query: () => ({ ...toValue(filters) }),
    isEmpty: data => data.sheets.length === 0,
  });
}

export function useSheetDetail(lens: 'team' | 'time', id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<SheetDetail>(() => (lens === 'team' ? `${BASE}/team/sheets/${toValue(id)}` : `${BASE}/sheets/${toValue(id)}`));
}

export function useCalendars() {
  return useHuvelaQuery<CalendarView[]>(`${BASE}/calendars`);
}

export function usePeriods() {
  return useHuvelaQuery<PeriodView[]>(`${BASE}/periods`, { isEmpty: rows => rows.length === 0 });
}

export function useImpacts() {
  return useHuvelaQuery<{ items: readonly ImpactItem[] }>(`${BASE}/closing/impacts`, { isEmpty: data => data.items.length === 0 });
}

export function useMyStatements() {
  return useHuvelaQuery<{ linked: boolean; items: MyStatementItem[] }>(`${BASE}/me/statements`, { isEmpty: data => data.linked && data.items.length === 0 });
}

export function useMySheetStatement(sheetId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<MyStatementView>(() => `${BASE}/me/statements/${toValue(sheetId)}`);
}

export const useCloseSheets = () => useHuvelaCommand<{ sheetIds: string[] }, CloseOutcome>('POST', `${BASE}/sheets/close`);
export const useMarkReviewed = (lens: 'team' | 'time') => useHuvelaCommand<{ sheetIds: string[] }, { reviewed: string[] }>('POST', lens === 'team' ? `${BASE}/team/sheets/review` : `${BASE}/sheets/review`);
export const useWaiveGate = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ gate: 'manager_review' | 'acquisition'; reason: string }, unknown>('POST', () => `${BASE}/sheets/${toValue(id)}/waive`);
export const useReopenSheet = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ reason: string }, { sheetId: string }>('POST', () => `${BASE}/sheets/${toValue(id)}/reopen`);
export const useResolveImpact = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ resolution: 'reopen' | 'carry' | 'no_effect'; note?: string | null }, unknown>('POST', () => `${BASE}/closing/impacts/${toValue(id)}/resolve`);
export const useSaveCalendar = () => useHuvelaCommand<Omit<CalendarView, 'id'>, CalendarView>('POST', `${BASE}/calendars`);
export const useAcknowledgeStatement = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ contentHash: string; locale?: string | null }, unknown>('POST', () => `${BASE}/me/statements/${toValue(id)}/acknowledge`);
export const useContestStatement = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ day?: string | null; text: string }, unknown>('POST', () => `${BASE}/me/statements/${toValue(id)}/contest`);
