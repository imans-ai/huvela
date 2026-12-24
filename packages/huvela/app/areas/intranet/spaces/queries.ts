/**
 * The Spaces group's reads and commands for the screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { SpaceInput, SpaceView } from './types';

const BASE = '/api/huvela/ui/intranet/spaces';

/** The Spaces the viewer reads (`mine`), or every Space for `huvela.intranet.spaces_manage` (`all`). */
export function useSpaces(input: { view: 'mine' | 'all' | 'discover' }) {
  return useHuvelaQuery<{ items: SpaceView[] }>(BASE, { query: { view: input.view }, isEmpty: response => response.items.length === 0 });
}

export function useSpace(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<SpaceView>(() => `${BASE}/${toValue(id)}`);
}

export function useSpaceCommands(id: MaybeRefOrGetter<string | null> = null) {
  return {
    create: useHuvelaCommand<SpaceInput, SpaceView>('POST', BASE),
    save: useHuvelaCommand<SpaceInput, SpaceView>('PATCH', () => `${BASE}/${toValue(id) ?? ''}`),
  };
}
