/**
 * The `cycles` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance/cycles`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { TemplateRowView } from '../templates/types';
import type { CycleDraftBody, CycleReviewRow, CycleView, EligibilityRule, PopulationPreview } from './types';

const BASE = '/api/huvela/ui/performance/cycles';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** Every Review Cycle with its counts. */
export function useCycles(): HuvelaQuery<CycleView[]> {
  return useHuvelaQuery<CycleView[]>(BASE, { isEmpty: rows => rows.length === 0 });
}

/** One cycle with its counts. */
export function useCycle(cycleId: MaybeRefOrGetter<string>): HuvelaQuery<CycleView> {
  return useHuvelaQuery<CycleView>(() => `${BASE}/${id(cycleId)}`);
}

/** The reviews of a cycle the viewer's Grant reaches. */
export function useCycleReviews(cycleId: MaybeRefOrGetter<string>): HuvelaQuery<CycleReviewRow[]> {
  return useHuvelaQuery<CycleReviewRow[]>(() => `${BASE}/${id(cycleId)}/reviews`, { isEmpty: rows => rows.length === 0 });
}

/** The population a draft cycle would launch over, with its hash. */
export function useCyclePopulation(cycleId: MaybeRefOrGetter<string>): HuvelaQuery<PopulationPreview> {
  return useHuvelaQuery<PopulationPreview>(() => `${BASE}/${id(cycleId)}/population`);
}

/** The published templates a cycle may be launched from. */
export function useLaunchTemplates(): HuvelaQuery<TemplateRowView[]> {
  return useHuvelaQuery<TemplateRowView[]>(`${BASE}/templates`, { select: rows => rows.filter(row => row.currentVersion !== null) });
}

/** Every cycle command the screens send. */
export function useCycleCommands(cycleId: MaybeRefOrGetter<string> = '') {
  return {
    preview: useHuvelaCommand<{ rule: EligibilityRule; referenceDate: string }, PopulationPreview>('POST', `${BASE}/population`),
    create: useHuvelaCommand<CycleDraftBody, CycleView>('POST', BASE),
    launch: useHuvelaCommand<{ previewHash: string }, CycleView>('POST', () => `${BASE}/${id(cycleId)}/launch`),
    cancel: useHuvelaCommand<{ reason: string }, CycleView>('POST', () => `${BASE}/${id(cycleId)}/cancel`),
    release: useHuvelaCommand<Record<string, never>, { cycleId: string; released: number; skipped: number }>('POST', () => `${BASE}/${id(cycleId)}/release`),
  };
}
