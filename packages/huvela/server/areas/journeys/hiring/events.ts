/**
 * The events the hiring group publishes: a Hiring Case opened (its relationship drafted), ready
 * (nothing blocks the confirmation), formalized (the relationship confirmed) and cancelled. Data
 * holds references and codes only, never a section's values or a reason. Recruiting reacts to the
 * people area's own `people.relationship.cancelled.v1`, not to these (ADR 0075).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { CASE_SOURCES } from './domain/model';

const caseData = {
  caseId: Id.schema,
  personId: Id.schema,
  relationshipId: Id.schema,
  source: z.enum(CASE_SOURCES),
};

export const hiringOpened = defineEventType('journeys.hiring.opened.v1', z.object(caseData));
export const hiringReady = defineEventType('journeys.hiring.ready.v1', z.object(caseData));
export const hiringFormalized = defineEventType('journeys.hiring.formalized.v1', z.object(caseData));
export const hiringCancelled = defineEventType('journeys.hiring.cancelled.v1', z.object({ ...caseData, relationshipId: Id.schema.nullable() }));
