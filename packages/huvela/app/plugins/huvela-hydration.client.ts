/**
 * Hydrates with the same state the server rendered: the shell's device preferences in local
 * storage are held back until the app has mounted, then restored and re-read (see
 * `app/kernel/screens/hydration.ts`).
 */
import {
  SHELL_PREFERENCE_KEYS,
  holdPreferences,
  restorePreferences,
} from '../kernel/screens/hydration';

export default defineNuxtPlugin({
  name: 'huvela-hydration',
  order: -50,
  setup(nuxtApp) {
    let held: ReturnType<typeof holdPreferences> = [];
    try {
      held = holdPreferences(window.localStorage, SHELL_PREFERENCE_KEYS);
    }
    catch {
      return;
    }
    nuxtApp.hook('app:mounted', () => {
      try {
        for (const preference of restorePreferences(window.localStorage, held)) {
          window.dispatchEvent(new StorageEvent('storage', {
            key: preference.key,
            newValue: preference.value,
            storageArea: window.localStorage,
          }));
        }
      }
      catch {
        // Storage is unavailable: the shell falls back to its defaults.
      }
    });
  },
});
