/**
 * The events of the governance area. Data holds references only.
 *
 * - `governance.consent.withdrawn.v1`: a consent was withdrawn. The owning area (`owner`: the
 *   module folder, `governance` for a Catalog purpose) ends the purpose for the Person.
 * - `governance.consent.expired.v1`: a consent reached its expiry day without a renewal. The same.
 *
 * Each is published once per consent; a subscriber must still be idempotent.
 */
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { defineEventType } from '../../kernel/outbox';

const consentEnded = z.object({
  consentId: Id.schema,
  purpose: z.string(),
  owner: z.string(),
  personId: Id.schema,
  legalEntityId: Id.schema,
});

export const consentWithdrawn = defineEventType('governance.consent.withdrawn.v1', consentEnded);
export const consentExpired = defineEventType('governance.consent.expired.v1', consentEnded);
