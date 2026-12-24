/**
 * The events the offboarding group publishes: `journeys.offboarding.communicated.v1` when the
 * Communication is recorded, never earlier, so nothing reacts to an undisclosed case; and
 * `journeys.offboarding.closed.v1` when HR closes it. Data holds references, the Modality and the
 * dates, never the reason, the assessment or a note. Climate's exit Series triggers on the first.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { TERMINATION_MODALITIES } from '../../people';

const caseData = {
  caseId: Id.schema,
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  modality: z.enum(TERMINATION_MODALITIES),
  lastDayWorked: LocalDate.schema,
  terminationDate: LocalDate.schema,
};

export const offboardingCommunicated = defineEventType('journeys.offboarding.communicated.v1', z.object(caseData));
export const offboardingClosed = defineEventType('journeys.offboarding.closed.v1', z.object(caseData));
