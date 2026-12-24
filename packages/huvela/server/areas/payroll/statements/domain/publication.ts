/**
 * The publication fact of a run from its statements, as pure rules. No I/O.
 *
 * Publication is a fact of the run, not a state: `not_started` until a current statement is
 * published, `partial` while one is ready or withheld, `complete` when every current statement is
 * published; `waived` is kept once a person waived it with a reason. A superseded statement is no
 * longer current.
 */
import type { StatementState } from '../schema';

export type PublicationFact = 'not_started' | 'partial' | 'complete' | 'waived';

export function publicationOf(statements: readonly StatementState[], current: PublicationFact): PublicationFact {
  const live = statements.filter(state => state !== 'superseded');
  const published = live.filter(state => state === 'published').length;
  if (live.length > 0 && published === live.length) return 'complete';
  if (current === 'waived') return 'waived';
  return published > 0 ? 'partial' : 'not_started';
}

/**
 * Whether a statement's Person may see it: once it was published, and afterwards when a later one
 * superseded it. A statement superseded before it was ever published (it has no Document) never is.
 */
export const visibleToPerson = (statement: { readonly state: StatementState; readonly documentVersionId: string | null }): boolean =>
  statement.state === 'published' || (statement.state === 'superseded' && statement.documentVersionId !== null);
