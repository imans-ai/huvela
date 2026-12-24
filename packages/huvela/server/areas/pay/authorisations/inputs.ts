/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * legal basis and its evidence are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { BASES, LIMIT_KINDS, OPPOSITION_CHANNELS } from './domain/basis';

export const authorisationInput = z.object({
  relationshipId: Id.schema,
  basis: z.enum(BASES),
  evidenceDocumentId: Id.schema.nullish(),
  agreementId: Id.schema.nullish(),
  clauseVersionId: Id.schema.nullish(),
  reference: z.string().trim().max(200).nullish(),
  limitKind: z.enum(LIMIT_KINDS).nullish(),
  limitAmount: z.string().trim().max(24).nullish(),
  limitRate: z.string().trim().max(24).nullish(),
  validFrom: LocalDate.schema,
  validUntil: LocalDate.schema.nullish(),
  runKinds: z.array(z.string().trim().min(1).max(40)).max(20).nullish(),
  note: z.string().trim().max(2000).nullish(),
});

export const revokeInput = z.object({
  authorisationId: Id.schema,
  from: LocalDate.schema,
  reason: z.string().trim().min(1).max(1000),
});

export const payeeInput = z.object({
  authorisationId: Id.schema,
  name: z.string().trim().min(1).max(160),
  identifier: z.string().trim().max(40).nullish(),
  scheme: z.string().trim().max(40).nullish(),
  details: z.record(z.string(), z.string().max(80)).nullish(),
});

export const oppositionInput = z.object({
  relationshipId: Id.schema,
  agreementId: Id.schema,
  clauseVersionId: Id.schema,
  receivedOn: LocalDate.schema,
  channel: z.enum(OPPOSITION_CHANNELS),
  evidenceDocumentId: Id.schema.nullish(),
  note: z.string().trim().max(2000).nullish(),
});

export const withdrawInput = z.object({
  oppositionId: Id.schema,
  receivedOn: LocalDate.schema,
  channel: z.enum(OPPOSITION_CHANNELS),
  note: z.string().trim().max(2000).nullish(),
});

export const noInput = z.object({}).strict();
