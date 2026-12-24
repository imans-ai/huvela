/** Shared-device state is local to the screen. A response from a finished sitting is discarded. */
export function kioskSession(clear: () => void, now = Date.now) {
  const idleMs = 60_000;
  let generation = 0;
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function finish() {
    clearTimeout(timer);
    deadline = 0;
    generation++;
    clear();
  }

  function touch() {
    if (deadline && deadline <= now()) finish();
    deadline = now() + idleMs;
    clearTimeout(timer);
    timer = setTimeout(finish, idleMs);
  }

  return {
    finish, touch,
    capture() {
      touch();
      const request = generation;
      return () => request === generation && deadline > now();
    },
  };
}
