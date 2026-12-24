/**
 * The requisitions group's reads and commands for the screens: one composable per route.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { MyRequisitions, RequisitionChoices, RequisitionDetail, RequisitionResult, RequisitionSummary } from './types';

const BASE = '/api/huvela/ui/recruiting/requisitions';

export function useRequisitions(filters: MaybeRefOrGetter<{ state?: string; search?: string }> = {}) {
  return useHuvelaQuery<RequisitionSummary[]>(BASE, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

export function useRequisition(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<RequisitionDetail>(() => `${BASE}/${toValue(id)}`);
}

export function useMyRequisitions() {
  return useHuvelaQuery<MyRequisitions>(`${BASE}/mine`);
}

export function useRequisitionChoices() {
  return useHuvelaQuery<RequisitionChoices>(`${BASE}/choices`);
}

/** Every requisition command the screens send, by route; `id` names the requisition the record commands act on. */
export function useRequisitionCommands(id: MaybeRefOrGetter<string> = '') {
  const of = (action: string) => () => `${BASE}/${toValue(id)}/${action}`;
  return {
    draft: useHuvelaCommand<Record<string, unknown>, RequisitionResult>('POST', BASE),
    submit: useHuvelaCommand<Record<string, never>, RequisitionResult>('POST', of('submit')),
    amend: useHuvelaCommand<Record<string, unknown>, RequisitionResult>('POST', of('amend')),
    cancel: useHuvelaCommand<{ reason: string }, RequisitionResult>('POST', of('cancel')),
    authorise: useHuvelaCommand<Record<string, never>, RequisitionResult>('POST', of('authorise')),
    freeze: useHuvelaCommand<{ reason: string }, RequisitionResult>('POST', of('freeze')),
    unfreeze: useHuvelaCommand<Record<string, never>, RequisitionResult>('POST', of('unfreeze')),
  };
}

/** The badge colour of a requisition's state, always shown with its label. */
export function stateColor(state: RequisitionSummary['state']): 'neutral' | 'info' | 'warning' | 'success' | 'error' {
  if (state === 'authorised') return 'success';
  if (state === 'pending_approval') return 'info';
  if (state === 'returned') return 'warning';
  if (state === 'rejected' || state === 'cancelled') return 'error';
  return 'neutral';
}
