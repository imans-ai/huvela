import type { Evaluation, Granularity, Period, ScopeOption, StandardScope } from '../../../kernel/analytics';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

export const copy = 'huvela.insights.explorer';
const base = '/api/huvela/ui/insights';
export type Display = 'table' | 'line' | 'bar';
export type Compare = 'previous_period' | 'same_period_last_year' | { scope: StandardScope } | null;
export interface ExplorerQuery {
  metrics: string[];
  dimensions: string[];
  filters: Record<string, string[]>;
  period: Period;
  granularity: Granularity;
  scope: StandardScope;
  display: Display;
  compare: Compare;
}
export interface Exploration {
  display: Display;
  series: readonly { metric: string; current: Evaluation; comparison: Evaluation['compare'] }[];
}
export interface ViewSummary {
  id: string;
  title: string;
  version: number;
  owned: boolean;
  state: 'ok' | 'needs_review' | 'broken';
  definitions: Record<string, number>;
}
export interface ShareTarget { kind: 'person' | 'profile'; target: string }
interface SavedView extends ViewSummary {
  query: ExplorerQuery;
  pinnedDefinitions: Record<string, number>;
  shares: ShareTarget[];
  evaluation: Exploration | null;
  errorKey: string | null;
}
interface Board { id: string; title: string; version: number }
interface Options {
  metrics: readonly { code: string; labelKey: string; dimensions: readonly string[]; filters: readonly string[]; grain: string }[];
  legalEntities: readonly ScopeOption[];
  establishments: readonly ScopeOption[];
  units: readonly ScopeOption[];
}

export const useExplorerOptions = () => useHuvelaQuery<Options>(`${base}/explore`);
export const useExplore = () => useHuvelaCommand<ExplorerQuery, Exploration>('POST', `${base}/explore`);
export const useRetain = () => useHuvelaCommand<{ query: ExplorerQuery; mode: 'freeze' | 'export'; reason?: string }, { items: { id: string; metric: string; csv?: string }[] }>('POST', `${base}/explore/retain`);
export const useSavedViews = () => useHuvelaQuery<{ views: ViewSummary[]; pinboards: Board[] }>(`${base}/views`);
export const useSavedView = (id: () => string) => useHuvelaQuery<SavedView>(() => `${base}/views/${id()}`);
export const usePinboard = (id: () => string) => useHuvelaQuery<Board & { views: ViewSummary[] }>(() => `${base}/pinboards/${id()}`);
export const useSaveView = () => useHuvelaCommand<{ id?: string; title: string; query: ExplorerQuery }, ViewSummary>('POST', `${base}/views`);
export const useSavePinboard = () => useHuvelaCommand<{ id?: string; title: string; viewIds: string[] }, Board>('POST', `${base}/pinboards`);
export const useShareView = (id: () => string) => useHuvelaCommand<{ targets: ShareTarget[] }, { id: string; version: number }>('POST', () => `${base}/views/${id()}/share`);
export const useConfirmView = (id: () => string) => useHuvelaCommand<{ definitions: Record<string, number> }, ViewSummary>('POST', () => `${base}/views/${id()}/confirm`);
export const useDeleteView = (id: () => string) => useHuvelaCommand<Record<string, never>, { id: string }>('DELETE', () => `${base}/views/${id()}`);
