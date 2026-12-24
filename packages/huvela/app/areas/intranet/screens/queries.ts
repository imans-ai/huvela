/**
 * The device paths' reads and commands for the screens. Both run only on an enrolled Device, whose
 * credential the Host presents (the device page route is a Host request): a Host User's session
 * gets the no-access state.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { KioskConfirmResult, KioskConfirmationsView, KioskWorkerInput, ScreenFeedView } from './types';

const BASE = '/api/huvela/ui/intranet';

/** What a Notice Screen shows. */
export function useScreenFeed(): HuvelaQuery<ScreenFeedView> {
  return useHuvelaQuery<ScreenFeedView>(`${BASE}/screen`, { isEmpty: view => view.items.length === 0 });
}

/** At a kiosk: what the worker the PIN identifies still has to confirm. */
export function useKioskConfirmations() {
  return useHuvelaCommand<KioskWorkerInput & { locale: string }, KioskConfirmationsView>('POST', `${BASE}/kiosk/confirmations`);
}

/** At a kiosk: the identified worker confirms the version shown. */
export function useKioskConfirm(publicationId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<KioskWorkerInput & { version: number; variant: string; locale: string }, KioskConfirmResult>(
    'POST',
    () => `${BASE}/kiosk/confirmations/${toValue(publicationId)}/confirm`,
  );
}
