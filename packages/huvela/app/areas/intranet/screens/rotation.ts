/**
 * The Notice Screen's rotation and the kiosk's sitting, as pure functions (no Vue or Nuxt runtime),
 * tested under `test/client/`.
 */

/** The announcement shown after `current` among `count`, wrapping; `-1` steps back. */
export function stepIndex(current: number, count: number, step: 1 | -1 = 1): number {
  if (count <= 0) return 0;
  return (((current + step) % count) + count) % count;
}

/** The index to keep when the feed is read again: the same announcement if it is still there, else the first. */
export function keepIndex(ids: readonly string[], currentId: string | null): number {
  if (currentId === null) return 0;
  const found = ids.indexOf(currentId);
  return found < 0 ? 0 : found;
}

/** How long a kiosk keeps a worker's sitting without a touch before it forgets the PIN. */
export const KIOSK_IDLE_SECONDS = 60;

/** How often a Notice Screen reads its feed again. */
export const SCREEN_REFRESH_SECONDS = 300;
