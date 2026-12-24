/**
 * The shapes the `treatment` group's routes accept, as zod schemas: the same shapes as its
 * commands and queries. Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { MAX_BULK_ITEMS } from './domain/requests';
import { DEVIATIONS, DISPOSITIONS, MARK_DIRECTIONS } from './schema';

const text = (max: number) => z.string().max(max);

export const operationInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('include'),
    instant: Instant.schema,
    timeZone: TimeZone.schema,
    direction: z.enum(MARK_DIRECTIONS).nullable().optional(),
    reasonCode: z.string().min(1).max(60),
    note: text(1000).nullable().optional(),
  }),
  z.object({
    kind: z.literal('disregard'),
    targetJournalId: Id.schema,
    reasonCode: z.string().min(1).max(60).nullable().optional(),
    note: text(1000).nullable().optional(),
  }),
  z.object({
    kind: z.literal('pair'),
    targetJournalId: Id.schema,
    direction: z.enum(MARK_DIRECTIONS).nullable().optional(),
    pairDay: LocalDate.schema.nullable().optional(),
    reasonCode: z.string().min(1).max(60).nullable().optional(),
    note: text(1000).nullable().optional(),
  }),
]);

export const justificationInput = z.object({
  deviation: z.enum(DEVIATIONS),
  reasonCode: z.string().min(1).max(60),
  disposition: z.enum(DISPOSITIONS),
  seconds: z.number().int().min(1).max(86400).nullable().optional(),
  evidenceDocumentIds: z.array(Id.schema).max(5).optional(),
  note: text(1000).nullable().optional(),
});

export const requestTreatmentInput = z.object({
  relationshipId: Id.schema,
  day: LocalDate.schema,
  operations: z.array(operationInput).max(20),
  justifications: z.array(justificationInput).max(10),
  reason: text(2000).nullable().optional(),
  submit: z.boolean().optional(),
  requestId: Id.schema.nullable().optional(),
});

export const requestRef = z.object({ requestId: Id.schema });

export const withdrawInput = z.object({ requestId: Id.schema, reason: text(2000).nullable().optional() });

export const decideInput = z.object({
  requestId: Id.schema,
  outcome: z.enum(['approve', 'reject', 'return']),
  comment: text(2000).nullable().optional(),
});

export const bulkJustificationInput = z.object({
  items: z.array(z.object({
    relationshipId: Id.schema,
    day: LocalDate.schema,
    deviation: z.enum(DEVIATIONS),
    seconds: z.number().int().min(1).max(86400).nullable().optional(),
  })).min(1).max(MAX_BULK_ITEMS),
  reasonCode: z.string().min(1).max(60),
  disposition: z.enum(DISPOSITIONS),
  note: z.string().min(1).max(2000),
  evidenceDocumentIds: z.array(Id.schema).max(5).optional(),
});

export const declareTimeInput = z.object({
  relationshipId: Id.schema,
  day: LocalDate.schema,
  startsAt: Instant.schema,
  endsAt: Instant.schema,
  timeZone: TimeZone.schema,
  reasonCode: z.string().min(1).max(60),
  note: text(2000).nullable().optional(),
  evidenceDocumentIds: z.array(Id.schema).max(5).optional(),
});

export const declaredRef = z.object({ declaredTimeId: Id.schema });

export const contestInput = z.object({
  relationshipId: Id.schema,
  target: z.enum(['treatment', 'day']),
  targetId: Id.schema.nullable().optional(),
  day: LocalDate.schema.nullable().optional(),
  text: z.string().min(1).max(4000),
});

export const answerContestInput = z.object({
  contestId: Id.schema,
  outcome: z.enum(['upheld', 'partly_upheld', 'dismissed']),
  answer: z.string().min(1).max(4000),
});

export const contestRef = z.object({ contestId: Id.schema });

export const myTreatmentsInput = z.object({ relationshipId: Id.schema.optional() });

export const adjustmentContextInput = z.object({ relationshipId: Id.schema.optional(), day: LocalDate.schema });

export const requestFiltersInput = z.object({
  state: z.enum(['open', 'closed', 'all']).optional(),
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
  legalEntityId: Id.schema.optional(),
});

export const nothing = z.object({});
