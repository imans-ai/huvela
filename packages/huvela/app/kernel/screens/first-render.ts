import { provideSSRWidth } from '@vueuse/core';
import { type App, h, watch } from 'vue';

/** The shell uses its wide layout until components can read the viewport on mount. */
export function installShellViewport(app: App): void {
  provideSSRWidth(Number.POSITIVE_INFINITY, app);
}

/**
 * Initialize editable state from screen data, including data that arrives during SSR.
 * Vue stops non-sync setup watchers on the server after their initial run, which
 * sees an empty query; hydration starts with the already-populated payload.
 */
export function watchScreenData<T>(source: () => T, update: (value: T) => void): void {
  watch(source, value => update(value), { immediate: true, flush: 'sync' });
}

/** A UTable header with no label, but a real node in both SSR and client output. */
export const blankTableHeader = () => h('span');
