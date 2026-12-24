/**
 * The events of a Collective Absence (`time-off.collective.applied| cancelled.v1`): references and
 * dates only. Each member's Absences publish their own events.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';

const data = z.object({
  collectiveAbsenceId: Id.schema,
  legalEntityId: Id.schema,
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
});

export const collectiveApplied = defineEventType('time-off.collective.applied.v1', data);
export const collectiveCancelled = defineEventType('time-off.collective.cancelled.v1', data);
