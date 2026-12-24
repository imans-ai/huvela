/**
 * The events the `competencies` area publishes: references only, never a level. A consumer that
 * needs the level reads `standing` under its own actor; holding an event grants nothing.
 */
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { defineEventType } from '../../kernel/outbox';
import { LocalDate } from '../../kernel/time';
import { ASSESSMENT_SOURCES } from './schema';

/** Assessed levels of one relationship were recorded from a source version (a released review result). */
export const assessmentRecorded = defineEventType('competencies.assessment.recorded.v1', z.object({
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  sourceKind: z.enum(ASSESSMENT_SOURCES),
  sourceId: Id.schema,
  sourceVersion: z.number().int().min(1),
  assessedOn: LocalDate.schema,
}));

/** The assessed levels a source recorded were withdrawn. */
export const assessmentWithdrawn = defineEventType('competencies.assessment.withdrawn.v1', z.object({
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  sourceKind: z.enum(ASSESSMENT_SOURCES),
  sourceId: Id.schema,
}));
