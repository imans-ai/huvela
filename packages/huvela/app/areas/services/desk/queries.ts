/**
 * The settings reads and commands of Desks and Desk Services for the screens.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { DeskServiceView, DeskView } from './types';

const BASE = '/api/huvela/ui/services';

export function useDesks() {
  return useHuvelaQuery<{ items: readonly DeskView[] }>(`${BASE}/desks`, { isEmpty: list => list.items.length === 0 });
}

export function useDeskServices() {
  return useHuvelaQuery<{ items: readonly DeskServiceView[] }>(`${BASE}/desk-services`, { isEmpty: list => list.items.length === 0 });
}

export function useSaveDesk(key: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<Record<string, unknown>, DeskView>('PUT', () => `${BASE}/desks/${encodeURIComponent(toValue(key))}`);
}

/** The writes of one Desk Service: its draft terms, its settings, publish and retire. */
export function useDeskServiceCommands(key: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/desk-services/${encodeURIComponent(toValue(key))}/${action}`;
  return {
    draft: useHuvelaCommand<{ terms: Record<string, unknown> }, DeskServiceView>('PUT', path('draft')),
    settings: useHuvelaCommand<Record<string, unknown>, DeskServiceView>('PUT', path('settings')),
    publish: useHuvelaCommand<Record<string, never>, DeskServiceView>('POST', path('publish')),
    retire: useHuvelaCommand<{ reason: string }, DeskServiceView>('POST', path('retire')),
  };
}
