/**
 * The composables of the `base` client group, so the step, the tab and the pages never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type { MyPayView, PayScheduleRow, PayView } from './types';

const BASE = '/api/huvela/ui/pay';

/** The Pay Schedules of one Legal Entity, or of every one. */
export function usePaySchedules(legalEntityId: MaybeRefOrGetter<string | null> = null): HuvelaQuery<readonly PayScheduleRow[]> {
  return useHuvelaQuery<readonly PayScheduleRow[]>(`${BASE}/schedules`, {
    query: () => (toValue(legalEntityId) ? { legalEntityId: toValue(legalEntityId)! } : {}),
    isEmpty: rows => rows.length === 0,
  });
}

/** The Pay tab of a Person Record: base pay of the relationships the viewer reaches. */
export function usePayOf(personId: MaybeRefOrGetter<string>): HuvelaQuery<PayView> {
  return useHuvelaQuery<PayView>(() => `${BASE}/persons/${toValue(personId)}/pay`, {
    isEmpty: view => view.relationships.length === 0,
  });
}

/** "My pay": the signed-in person's own base pay (`linked: false` when the user is linked to no Person). */
export function useMyPay(): HuvelaQuery<MyPayView> {
  return useHuvelaQuery<MyPayView>(`${BASE}/me`, {
    isEmpty: view => view.relationships.length === 0,
  });
}
