/**
 * The event the group publishes when the decision is recorded. Data holds references and dates
 * only: never the reason.
 *
 * The session log names it `people.visibility_restriction.changed.v1`; the outbox refuses an
 * underscore in an entity name, so the entity is written `visibilityRestriction`.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

export const RESTRICTION_CHANGES = ['set', 'lifted'] as const;

/** A Visibility Restriction was set or lifted: consumers that publish people (exports, birthdays) re-read the Directory. */
export const visibilityRestrictionChanged = defineEventType('people.visibilityRestriction.changed.v1', z.object({
  restrictionId: Id.schema,
  personId: Id.schema,
  change: z.enum(RESTRICTION_CHANGES),
  validFrom: LocalDate.schema,
  validTo: LocalDate.schema.nullable(),
  liftedOn: LocalDate.schema.nullable(),
}));
