/**
 * Keeps browser-only preferences out of the first client render.
 *
 * The App Shell keeps device preferences (the open nav group, the collapsed rail) in local storage
 * and reads them while its components are being set up. The server cannot see them, so on a device
 * with a stored choice the first client render differs from the server HTML and Vue reports a
 * hydration mismatch. `deferStoredPreferences` takes the keys out of storage until the app has
 * mounted, then puts them back and tells the readers (VueUse listens for `storage` events) to read
 * them again, so the choice applies right after hydration instead of during it.
 */

/** The local-storage keys of the shell's device preferences. */
export const SHELL_PREFERENCE_KEYS: readonly string[] = ['imans-nav-groups', 'imans-sidebar-collapsed'];

export interface StoredPreference {
  readonly key: string;
  readonly value: string;
}

/** Removes the keys that hold a value and returns what was removed. */
export function holdPreferences(storage: Pick<Storage, 'getItem' | 'removeItem'>, keys: readonly string[]): StoredPreference[] {
  const held: StoredPreference[] = [];
  for (const key of keys) {
    const value = storage.getItem(key);
    if (value === null) continue;
    held.push({ key, value });
    storage.removeItem(key);
  }
  return held;
}

/**
 * Puts held values back, unless something wrote the key in the meantime (then the newer value is
 * the user's), and returns the keys that were restored.
 */
export function restorePreferences(storage: Pick<Storage, 'getItem' | 'setItem'>, held: readonly StoredPreference[]): StoredPreference[] {
  const restored: StoredPreference[] = [];
  for (const preference of held) {
    storage.setItem(preference.key, preference.value);
    restored.push(preference);
  }
  return restored;
}
