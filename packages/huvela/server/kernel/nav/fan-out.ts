/**
 * Asking every registered source at once (module map: "a source that fails or is slow"). Each
 * source is called with the request context outside any transaction, so the source's own query
 * opens its own read transaction: one source's database error rolls back only its read, and on
 * node-postgres the sources run on separate connections in parallel. A source that throws, answers
 * something malformed or has not answered by the deadline is `unavailable`; the others are not held
 * up.
 */
import { loggable } from '../errors';

/** How long a source may take before it is reported unavailable. */
export const SOURCE_DEADLINE_MS = 2000;

export type Outcome<T>
  = | { readonly state: 'answered'; readonly value: T }
    | { readonly state: 'unavailable' };

/**
 * Runs `work` with a deadline. `check` names what is wrong with a malformed answer. A late answer
 * is dropped when it arrives; its failure is logged, never thrown.
 */
export async function withDeadline<T>(
  label: string,
  work: () => T | Promise<T>,
  check: (value: T) => string | null,
): Promise<Outcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), SOURCE_DEADLINE_MS);
  });
  const answer = Promise.resolve().then(work);
  try {
    const first = await Promise.race([answer.then(value => ({ value })), late]);
    if (first === 'late') {
      answer.catch((error: unknown) => console.error(`[huvela] ${label} failed after its deadline`, loggable(error)));
      console.warn(`[huvela] ${label} did not answer within ${SOURCE_DEADLINE_MS} ms`);
      return { state: 'unavailable' };
    }
    const problem = check(first.value);
    if (problem) {
      console.error(`[huvela] ${label} answered something malformed: ${problem}`);
      return { state: 'unavailable' };
    }
    return { state: 'answered', value: first.value };
  }
  catch (error) {
    console.error(`[huvela] ${label} failed`, loggable(error));
    return { state: 'unavailable' };
  }
  finally {
    clearTimeout(timer);
  }
}
