/**
 * The event this group publishes when the decision is recorded; `people.movement.applied.v1` is the
 * relationship core's and is published by the Movement core when any Movement is applied.
 * References and codes only.
 *
 * - `people.movementAuthority.ended.v1`: an Authorized Movement withdrawn, expired unused or stale
 *   at its release; below.
 * - `people.movement.cancelled.v1`: an applied Movement whose effective date was still ahead was
 *   cancelled, and its future rows with it. An area that scheduled due work from the applied event
 *   cancels it from this one. A cancelled `termination` is how a future end is undone: the
 *   relationship is open-ended again, and an area that acted on the applied termination (time off
 *   cancelled the requests and absences past the end) finds what it did by `movementId` and reads
 *   the relationship as it now stands. A past termination is corrected instead, and the Correction
 *   is published as an applied Movement with `correctsMovementId`. The cancellation's reason is
 *   free text and is not in the data.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_TYPES } from '../../relationships/core/domain/movement-types';

/**
 * `people.movementAuthority.ended.v1`: an Authorized Movement will not be applied under its
 * authority (ADR 0175): it was withdrawn, its authority expired unused, or what it was based on
 * changed before its release (`stale`). The module whose record holds the authority reacts (a
 * Decision Package's row goes to its worklist, an Offboarding Case back to HR); a new decision is
 * a new authority. References and codes only.
 */
export const movementAuthorityEnded = defineEventType('people.movementAuthority.ended.v1', z.object({
  movementId: Id.schema,
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  kind: z.string(),
  ref: z.string().nullable(),
  outcome: z.enum(['withdrawn', 'expired', 'stale']),
}));

export const movementCancelled = defineEventType('people.movement.cancelled.v1', z.object({
  movementId: Id.schema,
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  effectiveDate: LocalDate.schema,
  factGroups: z.array(z.string()),
}));
