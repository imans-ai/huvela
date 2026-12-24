/**
 * The shapes the requisition routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { RELATIONSHIP_KINDS } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { PAY_PERIODS, REQUISITION_KINDS } from './domain/terms';
import { REQUISITION_STATES } from './schema';

const decimal = z.string().trim().max(20).regex(/^\d+(\.\d{1,4})?$/).nullish();

export const nothing = z.object({});
export const byId = z.object({ id: Id.schema });
export const withReason = z.object({ id: Id.schema, reason: z.string().trim().max(1000) });

export const termsInput = z.object({
  title: z.string().trim().max(160),
  justification: z.string().trim().max(2000).nullish(),
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullish(),
  unitId: Id.schema,
  jobId: Id.schema,
  kind: z.enum(REQUISITION_KINDS),
  relationshipKind: z.enum(RELATIONSHIP_KINDS).nullish(),
  costCentreId: Id.schema.nullish(),
  slots: z.number().int(),
  budgetMin: decimal,
  budgetMax: decimal,
  currency: z.string().trim().length(3).nullish(),
  payPeriod: z.enum(PAY_PERIODS).nullish(),
  standing: z.boolean().optional(),
  validUntil: LocalDate.schema.nullish(),
  hiringManagerPersonId: Id.schema.nullish(),
  replacesRelationshipIds: z.array(Id.schema).max(200).nullish(),
});

export const draftInput = termsInput.extend({ id: Id.schema.nullish() });

export const amendInput = termsInput.extend({ id: Id.schema, reason: z.string().trim().max(1000) });

export const listQuery = z.object({
  state: z.enum(REQUISITION_STATES).optional(),
  search: z.string().trim().max(120).optional(),
});
