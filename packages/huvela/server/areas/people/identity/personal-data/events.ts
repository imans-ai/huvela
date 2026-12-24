/**
 * The events the group publishes. Data holds references and codes only, never a personal value.
 *
 * `people.personalData.applied.v1`: an applied change to a field group the Country Pack marks
 * statutory, one event per affected Legal Entity (the session log's
 * `people.personal_data.applied.v1`; the outbox refuses an underscore in the entity). The pack of
 * the filing area turns it into an obligation.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { FIELD_GROUPS } from './domain/policy';

export const personalDataApplied = defineEventType('people.personalData.applied.v1', z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  fieldGroup: z.enum(FIELD_GROUPS),
  kind: z.enum(['change', 'correction']),
  effectiveDate: LocalDate.schema,
  changeRequestId: Id.schema,
}));
