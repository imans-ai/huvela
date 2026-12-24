/**
 * The events of the `reviews` group: ids only, never a rating or a text, each with its Legal
 * Entity. A consumer reads a result through the area's entry point under its own actor; holding an
 * event grants nothing.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { AMENDMENT_REASONS, CONTEST_STATES } from './schema';

/** A review was released: its result version is sealed and its Result Document stored. */
export const reviewReleased = defineEventType('performance.review.released.v1', z.object({
  reviewId: Id.schema,
  relationshipId: Id.schema,
  resultVersionId: Id.schema,
  legalEntityId: Id.schema,
}));

const contest = z.object({ reviewId: Id.schema, contestId: Id.schema, caseId: Id.schema, resultVersionId: Id.schema, legalEntityId: Id.schema });
export const contestOpened = defineEventType('performance.contest.opened.v1', contest);
export const contestDecided = defineEventType('performance.contest.decided.v1', contest.extend({ state: z.enum(CONTEST_STATES) }));
export const resultSuperseded = defineEventType('performance.result.superseded.v1', z.object({
  reviewId: Id.schema, relationshipId: Id.schema, legalEntityId: Id.schema,
  previousVersionId: Id.schema, newVersionId: Id.schema, reason: z.enum(AMENDMENT_REASONS),
  consumers: z.array(z.string()),
}));
