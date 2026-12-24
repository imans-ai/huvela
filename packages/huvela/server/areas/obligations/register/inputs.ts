/**
 * The shapes the register's routes accept, as zod schemas (the screens mirror them). Shape only:
 * the rules are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { EVIDENCE_LEVELS, OBLIGATION_STATES, URGENCIES } from './domain/obligation';

/** A list in a query string: `a,b,c`. */
const list = <T extends z.ZodTypeAny>(item: T) => z.preprocess(value => (typeof value === 'string' ? value.split(',').filter(Boolean) : value), z.array(item)).optional();

export const worklistQuery = z.object({
  legalEntityIds: list(Id.schema),
  families: list(z.string().max(80)),
  states: list(z.enum(OBLIGATION_STATES)),
  urgency: z.enum(URGENCIES).optional(),
  kind: z.enum(['duty', 'filing']).optional(),
  dueFrom: LocalDate.schema.optional(),
  dueTo: LocalDate.schema.optional(),
  includeClosed: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
});

export const obligationRef = z.object({ obligationId: Id.schema }).transform(({ obligationId }) => ({ id: obligationId }));
export const personRef = z.object({ personId: Id.schema });

export const attemptInput = z.object({
  obligationId: Id.schema,
  level: z.enum(EVIDENCE_LEVELS),
  deliveredOn: LocalDate.schema,
  documentId: Id.schema.nullish(),
  receipt: z.string().trim().max(80).nullish(),
  paymentProof: z.boolean().nullish(),
  note: z.string().trim().max(500).nullish(),
  onBehalfOf: z.string().trim().max(120).nullish(),
});

export const reasonInput = z.object({ obligationId: Id.schema, reason: z.string().trim().min(1).max(500) });
export const reversedInput = reasonInput.extend({ decision: z.enum(['keep', 'lapse']) });

export const startCalendarInput = z.object({ from: LocalDate.schema.nullish() });

export const requirementRef = z.object({ requirementId: Id.schema }).transform(({ requirementId }) => ({ id: requirementId }));
export const rebuildInput = z.object({ requirementId: Id.schema, action: z.enum(['original', 'rectification', 'exclusion']) });
export const packageInput = z.object({ requirementIds: z.array(Id.schema).min(1).max(100), note: z.string().max(500).nullish() });
export const dispatchInput = z.object({
  packageId: Id.schema, channel: z.enum(['handoff', 'export', 'transmission']), dispatchedOn: LocalDate.schema,
  recipient: z.string().max(200).nullish(), documentId: Id.schema.nullish(), note: z.string().max(500).nullish(), onBehalfOf: z.string().max(120).nullish(),
});
export const responseInput = z.object({
  obligationId: Id.schema, outcome: z.enum(['accepted', 'rejected', 'processing']), respondedOn: LocalDate.schema,
  receipt: z.string().max(120).nullish(), messages: z.array(z.object({ code: z.string().max(60).nullable(), text: z.string().trim().min(1).max(2000) })).max(100).nullish(),
  documentId: Id.schema.nullish(), onBehalfOf: z.string().max(120).nullish(),
});
export const rejectionInput = z.object({
  responseId: Id.schema, disposition: z.enum(['correct_source', 'processor_corrected', 'no_change']), reason: z.string().trim().min(1).max(500), divergenceOpen: z.boolean().nullish(),
});
export const externalFilingInput = z.object({
  legalEntityId: Id.schema, eventType: z.string().trim().min(1).max(40), relationshipId: Id.schema.nullish(), factDate: LocalDate.schema.nullish(),
  receipt: z.string().trim().min(1).max(120), environment: z.enum(['production', 'restricted']).nullish(), documentId: Id.schema.nullish(), requirementId: Id.schema.nullish(),
});
