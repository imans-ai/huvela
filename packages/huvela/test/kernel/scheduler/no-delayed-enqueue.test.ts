/**
 * The CI check of ADR 0012: the scheduler is the only place that deals with time-driven work, so
 * no other code in the layer enqueues a delayed job. Timed work is scheduled as Due Work through
 * `server/kernel/scheduler`.
 *
 * One exception, named here: the outbox's wake-up job retries a failed delivery after a backoff.
 * The ADR makes the outbox the other half of the same machinery (nudged after commit, drained by
 * the tick), and the outbox cannot use the scheduler without a cycle, since the tick drains it.
 */
import { type Dirent, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const LAYER = fileURLToPath(new URL('../../../', import.meta.url));
/** Where layer code lives (tests are free to enqueue whatever a fake needs). */
const ROOTS = ['server', 'app', 'manifest', 'shared'];
/** The folders allowed to pass a delay to `jobs.enqueue`. */
const ALLOWED = ['server/kernel/scheduler/', 'server/kernel/outbox/'];
const SOURCE = /\.(?:[cm]?[jt]s|vue)$/;
/** A delay passed to the jobs seam, written out or shorthand (`{ delaySeconds }`). */
const DELAY = /\bdelaySeconds\b/;

function sourceFiles(folder: string): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  }
  catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return SOURCE.test(entry.name) && !/\.test\.[cm]?[jt]s$/.test(entry.name) ? [path] : [];
  });
}

/** Layer files, relative and in posix form, that pass a delay to the jobs seam outside the allowed folders. */
function delayedEnqueues(files: readonly { path: string; text: string }[]): string[] {
  return files
    .filter(file => !ALLOWED.some(folder => file.path.startsWith(folder)))
    .filter(file => DELAY.test(file.text))
    .map(file => file.path);
}

describe('delayed jobs', () => {
  it('are enqueued nowhere outside the scheduler (and the outbox\'s own retry)', () => {
    const files = ROOTS.flatMap(root => sourceFiles(join(LAYER, root))).map(path => ({
      path: relative(LAYER, path).split(sep).join('/'),
      text: readFileSync(path, 'utf8'),
    }));
    expect(files.length).toBeGreaterThan(50);
    expect(delayedEnqueues(files), 'Schedule Due Work through server/kernel/scheduler instead of enqueueing a delayed job (ADR 0012)').toEqual([]);
  });

  it('are found when an area or a kernel module enqueues one', () => {
    const enqueue = 'await ctx.jobs.enqueue(\'huvela.people.remind\', {}, { delaySeconds: 3600 });';
    expect(delayedEnqueues([
      { path: 'server/areas/people/store.ts', text: enqueue },
      { path: 'server/kernel/tasks/escalation.ts', text: 'const delaySeconds = 60;\nawait jobs.enqueue(name, {}, { delaySeconds });' },
      { path: 'server/kernel/scheduler/store.ts', text: enqueue },
      { path: 'server/kernel/outbox/store.ts', text: enqueue },
      { path: 'server/areas/people/import.ts', text: 'await ctx.jobs.enqueue(\'huvela.people.import\', { id });' },
    ])).toEqual(['server/areas/people/store.ts', 'server/kernel/tasks/escalation.ts']);
  });
});
