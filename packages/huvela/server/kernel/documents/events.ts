/**
 * The events of the documents module. Data holds references only.
 *
 * - `documents.acceptance.recorded.v1`: a Person accepted what was asked of them (in the app, in a
 *   ceremony, or on paper recorded on their behalf). A record waiting
 *   on the Acceptance (the request's `subject`: a Movement, a Task) re-reads `acceptanceStatus`
 *   and moves on; the subscriber must be idempotent.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineEventType } from '../outbox';

export const acceptanceRecorded = defineEventType('documents.acceptance.recorded.v1', z.object({
  acceptanceId: Id.schema,
  requestId: Id.schema,
  subjectKind: z.string().nullable(),
  subjectId: Id.schema.nullable(),
}));

/**
 * `documents.acceptance.declined.v1`: someone recorded on the Person's behalf that they refused to
 * sign or were unable to. The request is closed and not accepted; the record waiting on it decides
 * what follows (a new request, a witness statement, an exception).
 */
export const acceptanceDeclined = defineEventType('documents.acceptance.declined.v1', z.object({
  onBehalfId: Id.schema,
  requestId: Id.schema,
  outcome: z.enum(['refused', 'unable']),
  subjectKind: z.string().nullable(),
  subjectId: Id.schema.nullable(),
}));

/**
 * `documents.policy.published.v1`: a Policy Document published a version, its first or a new one;
 * once per version. Services' Articles that link the policy and the intranet's announcements and
 * library re-read what they show; the subscriber must be idempotent. Ids only: never the text, the
 * title or who is on the member list.
 */
export const policyPublished = defineEventType('documents.policy.published.v1', z.object({
  policyId: Id.schema,
  documentId: Id.schema,
  versionId: Id.schema,
}));
