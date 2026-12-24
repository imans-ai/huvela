/**
 * Whether a draft relationship may still be deleted: it is a `draft`, none of its Movements left
 * `draft` (it was never submitted), and it was created no more than 30 days ago. Whether something
 * references it is the database's answer.
 */
import { Duration } from '../../../../../kernel/quantities';
import { Instant } from '../../../../../kernel/time';

/** How long after its creation HR may delete a draft never submitted (a default listed for validation). */
export const DRAFT_DELETION_DAYS = 30;

export type DraftVerdict = 'deletable' | 'not_a_draft' | 'draft_submitted' | 'draft_too_old';

export interface DraftFacts {
  readonly recordState: 'draft' | 'confirmed' | 'cancelled';
  readonly movementStates: readonly string[];
  readonly createdAt: Instant;
  readonly now: Instant;
}

export function draftDeletable(facts: DraftFacts): DraftVerdict {
  if (facts.recordState !== 'draft') return 'not_a_draft';
  if (facts.movementStates.some(state => state !== 'draft')) return 'draft_submitted';
  const until = Instant.plus(facts.createdAt, Duration.hours(DRAFT_DELETION_DAYS * 24));
  if (Instant.isAfter(facts.now, until)) return 'draft_too_old';
  return 'deletable';
}
