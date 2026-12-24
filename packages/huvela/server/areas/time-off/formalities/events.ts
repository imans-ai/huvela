/**
 * The events the `formalities` group publishes: references only. `time-off.formality.completed.v1`
 * when a step is done (authoritatively or locally) or waived; `time-off.formality.reopened.v1` when
 * a change to the absence invalidates a completed step (a filing whose reported facts moved needs
 * rework).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const formalityData = z.object({
  formalityId: Id.schema,
  absenceId: Id.schema.nullable(),
  collectiveAbsenceId: Id.schema.nullable(),
  legalEntityId: Id.schema,
});

export const formalityCompleted = defineEventType('time-off.formality.completed.v1', formalityData);
export const formalityReopened = defineEventType('time-off.formality.reopened.v1', formalityData);
