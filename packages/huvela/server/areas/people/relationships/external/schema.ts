/**
 * Tables of operation group `relationships/external` of the `people` area, in the `huvela` schema
 * (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_external_party` (in `./party-schema.ts`, which the core group's contract terms
 *   reference): the External Parties.
 * - `people_classification_review`: the confidential Classification Review of a non-employee
 *   relationship: answers to the indicator questions with the question-set version, the reviewer,
 *   their conclusion and chosen outcome, the review date and the next review date. `open` while it
 *   is being answered; once `concluded` it is never changed (a later review follows it). The Person
 *   and Legal Entity are copied from the relationship so that the access module reaches the row
 *   without a join.
 *
 * The contract terms' references to External Parties and to the Contract Coordinator are declared
 * in the core group's schema.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import { peopleRelationship } from '../core/schema';
import { type ClassificationAnswers, REVIEW_OUTCOMES, REVIEW_STATES } from './domain/classification';

export { peopleExternalParty } from './party-schema';

const column = (name: string) => sql.identifier(name);

export const peopleClassificationReview = tenantTable('people_classification_review', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  state: enumColumn('state', REVIEW_STATES).notNull(),
  ...classified({
    questionSet: text('question_set').notNull(),
    answers: jsonb('answers').$type<ClassificationAnswers>().notNull().default({}),
    /** The Host User who records the review, and the name they want shown. */
    reviewerUserId: text('reviewer_user_id').notNull(),
    reviewerName: text('reviewer_name').notNull(),
    /** The reviewer's conclusion, in their own words. */
    conclusion: text('conclusion'),
    outcome: enumColumn('outcome', REVIEW_OUTCOMES),
    reviewedOn: localDateColumn('reviewed_on'),
    nextReviewOn: localDateColumn('next_review_on'),
    concludedAt: instantColumn('concluded_at'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  check('people_classification_review_concluded_check', sql`${column('state')} = 'open' or (${column('outcome')} is not null and ${column('reviewed_on')} is not null and ${column('next_review_on')} is not null and ${column('concluded_at')} is not null)`),
  index('people_classification_review_relationship_idx').on(table.organizationId, table.relationshipId, table.createdAt),
  index('people_classification_review_due_idx').on(table.organizationId, table.nextReviewOn),
]);
