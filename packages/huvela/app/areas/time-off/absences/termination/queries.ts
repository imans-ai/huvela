/**
 * The composables of HR's worklist after a termination: the effects to restore or handle, restoring
 * one, dismissing one.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { TerminationEffectResult, TerminationWorklist } from './types';

const BASE = '/api/huvela/ui/time-off/terminations';

export function useTerminationWorklist(): HuvelaQuery<TerminationWorklist> {
  return useHuvelaQuery<TerminationWorklist>(BASE, { isEmpty: data => data.items.length === 0 });
}

export function useRestoreAfterTermination(effectId: MaybeRefOrGetter<string>): HuvelaCommand<{ previewToken?: string | null }, TerminationEffectResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(effectId)}/restore`);
}

export function useDismissTerminationEffect(effectId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, TerminationEffectResult> {
  return useHuvelaCommand('POST', () => `${BASE}/${toValue(effectId)}/dismiss`);
}
