/**
 * The group's contribution to the specialist people list (the persons group's frame): the worklist
 * `requirements-documents.pending_review`, the Persons with an upload waiting for review that the
 * viewer may decide. It is the review queue as a list: each Person's Documents tab holds the
 * accept and reject actions.
 */
import { inArray, sql } from 'drizzle-orm';
import type { PeopleListWorklist } from '../../identity/persons/ports';
import { reviewQueue } from './review';

export const PENDING_REVIEW = 'requirements-documents.pending_review';

export const pendingReview: PeopleListWorklist = {
  id: PENDING_REVIEW,
  async condition(ctx, { person }) {
    const queue = await reviewQueue(ctx, {});
    const ids = [...new Set(queue.items.map(item => item.personId))];
    return ids.length === 0 ? sql`false` : inArray(person, ids);
  },
};
