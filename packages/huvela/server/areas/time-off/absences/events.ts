/**
 * The events the group publishes when an absence is decided. References and dates only: never a
 * type, a category, a reason or a treatment. They are wake-ups: a reader asks `awayOn`,
 * `treatmentAt` or the absence itself for the facts.
 *
 * Names follow the module folder, then camelCase segments without underscores.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { OCCURRENCE_REF_KINDS } from './schema';

const absenceData = z.object({
  absenceId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
  /** The dates the write changed, `to` excluded; `null` runs on. */
  touchedFrom: LocalDate.schema,
  touchedTo: LocalDate.schema.nullable(),
});

export const absenceRecorded = defineEventType('time-off.absence.recorded.v1', absenceData);
export const absenceChanged = defineEventType('time-off.absence.changed.v1', absenceData);
export const absenceCorrected = defineEventType('time-off.absence.corrected.v1', absenceData);
export const absenceCancelled = defineEventType('time-off.absence.cancelled.v1', absenceData);
export const absenceReturnRecorded = defineEventType('time-off.absence.returnRecorded.v1', absenceData.extend({ returnedOn: LocalDate.schema }));

/**
 * An occupational nexus was recognised: a sickness
 * was corrected to a work accident. Published once per recognition; correcting it back and
 * recognising it again publishes again. `safety` raises its finding from it and pairs it with an
 * occurrence by the reference, when the absence carries one. No type, no reason: the reader asks
 * the absence.
 */
export const absenceNexusRecognised = defineEventType('time-off.absence.nexusRecognised.v1', z.object({
  absenceId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
  recognisedOn: LocalDate.schema,
  occurrenceRef: z.object({ kind: z.enum(OCCURRENCE_REF_KINDS), id: Id.schema }).nullable(),
}));
