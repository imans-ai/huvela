/**
 * Which relationship punches, pure. A punch is refused only for identification: the relationship
 * named is not the signed-in person's, is still a draft or was cancelled, or the person has several
 * that track time today and did not say which. Whatever the schedule, place or dates say is never a
 * reason (a status oddity is the annotation `status_not_active`).
 */

export interface PunchCandidate {
  readonly id: string;
  readonly recordState: 'draft' | 'confirmed' | 'cancelled';
  /** Started and not ended on the day it is today in the relationship's Legal Entity. */
  readonly inForceToday: boolean;
  /** Its worker category tracks time. */
  readonly tracksTime: boolean;
}

export type ChoiceRefusal = 'not_your_relationship' | 'relationship_cancelled' | 'relationship_not_confirmed' | 'no_relationship' | 'choose_relationship';

export type RelationshipChoice
  = | { readonly chosen: PunchCandidate }
    | { readonly refused: ChoiceRefusal };

/**
 * The relationship that punches, among all the signed-in person's relationships: the one named, or
 * the only confirmed one in force today that tracks time, or the only confirmed one at all.
 */
export function choosePunchingRelationship(candidates: readonly PunchCandidate[], wanted: string | undefined): RelationshipChoice {
  if (wanted !== undefined) {
    const found = candidates.find(item => item.id === wanted);
    if (!found) return { refused: 'not_your_relationship' };
    if (found.recordState === 'cancelled') return { refused: 'relationship_cancelled' };
    if (found.recordState === 'draft') return { refused: 'relationship_not_confirmed' };
    return { chosen: found };
  }
  const confirmed = candidates.filter(item => item.recordState === 'confirmed');
  const tracking = confirmed.filter(item => item.inForceToday && item.tracksTime);
  if (tracking.length === 1) return { chosen: tracking[0]! };
  if (tracking.length > 1) return { refused: 'choose_relationship' };
  if (confirmed.length === 1) return { chosen: confirmed[0]! };
  return { refused: confirmed.length === 0 ? 'no_relationship' : 'choose_relationship' };
}
