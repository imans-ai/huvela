/**
 * The events the candidacies group publishes: ids and codes only, none for a confidential Opening
 * and none per move (the transition table serves history).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { CLOSE_OUTCOMES, REASON_CLASSES } from '../configuration/domain/model';
import { CANDIDACY_ORIGINS } from './domain/model';

export const candidacyCreated = defineEventType('recruiting.candidacy.created.v1', z.object({
  candidacyId: Id.schema,
  openingId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  origin: z.enum(CANDIDACY_ORIGINS),
}));

export const candidacyClosed = defineEventType('recruiting.candidacy.closed.v1', z.object({
  candidacyId: Id.schema,
  openingId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  outcome: z.enum(CLOSE_OUTCOMES),
  reasonClass: z.enum(REASON_CLASSES),
}));

export const candidacyReopened = defineEventType('recruiting.candidacy.reopened.v1', z.object({
  candidacyId: Id.schema,
  openingId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
}));
