/**
 * The event operation group `observations` publishes: references only, never a note. A consumer
 * that needs more reads `observations` under its own actor.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { OBSERVATION_SOURCES } from './schema';

/** A Competency Observation was recorded about a Person. */
export const observationRecorded = defineEventType('competencies.observation.recorded.v1', z.object({
  personId: Id.schema,
  competencyId: Id.schema,
  source: z.enum(OBSERVATION_SOURCES),
  observedOn: LocalDate.schema,
}));
