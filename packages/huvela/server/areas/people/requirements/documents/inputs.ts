/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: types, classes, predicates and triggers are checked by the group.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../../../db/schema/columns';
import { Id } from '../../../../kernel/ids';
import { WORK_ARRANGEMENTS } from '../../../../kernel/people-port';
import { LocalDate } from '../../../../kernel/time';
import { RELATIONSHIP_KINDS } from '../../relationships/core/domain/traits';
import { DOCUMENT_SUBJECTS, READERS, SEVERITIES, UPLOADERS } from './domain/rules';

const code = z.string().trim().min(1).max(64);
const values = z.array(z.string().trim().min(1).max(64)).max(50);

export const predicateInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('relationship_kind'), values: z.array(z.enum(RELATIONSHIP_KINDS)).max(5) }),
  z.object({ kind: z.literal('worker_category'), values }),
  z.object({ kind: z.literal('job'), values: z.array(Id.schema).max(50) }),
  z.object({ kind: z.literal('job_attribute'), attribute: z.string().trim().max(40), values }),
  z.object({ kind: z.literal('establishment'), values: z.array(Id.schema).max(50) }),
  z.object({ kind: z.literal('legal_entity'), values: z.array(Id.schema).max(50) }),
  z.object({ kind: z.literal('foreign_national') }),
  z.object({ kind: z.literal('work_arrangement'), values: z.array(z.enum(WORK_ARRANGEMENTS)).max(3) }),
]);

export const triggerInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('at_confirmation') }),
  z.object({ kind: z.literal('before_start'), days: z.number().int() }),
  z.object({ kind: z.literal('every_months'), months: z.number().int() }),
  z.object({ kind: z.literal('before_expiry'), days: z.number().int() }),
]);

export const policiesQuery = z.object({
  legalEntityId: Id.schema.optional(),
});

export const savePolicyInput = z.object({
  type: code,
  subject: z.enum(DOCUMENT_SUBJECTS),
  dataClass: z.enum(DATA_CLASSES),
  retentionRule: z.string().trim().max(64),
  tracksExpiry: z.boolean(),
  expiryLeadDays: z.number().int().nullish(),
  acceptanceLevel: z.string().max(40).nullish(),
  uploadedBy: z.array(z.enum(UPLOADERS)).max(3),
  readBy: z.array(z.enum(READERS)).max(3),
  evidences: z.string().trim().max(40).nullish(),
});

export const saveRequirementInput = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('organization'),
    id: Id.schema.nullish(),
    type: code,
    predicates: z.array(predicateInput).max(10),
    trigger: triggerInput,
    severity: z.enum(SEVERITIES),
    dueDays: z.number().int(),
    justification: z.string().max(1000).nullish(),
    active: z.boolean().optional(),
  }),
  z.object({
    source: z.literal('pack'),
    packKey: code,
    heldOutsideReason: z.string().max(1000).nullable(),
  }),
]);

export const personQuery = z.object({
  personId: Id.schema,
  on: LocalDate.schema.optional(),
});

export const myQuery = z.object({
  on: LocalDate.schema.optional(),
});

export const relationshipRef = z.object({ relationshipId: Id.schema });

export const reviewInput = z.object({
  documentId: Id.schema,
  versionId: Id.schema,
  decision: z.enum(['accept', 'reject']),
  reason: z.string().max(1000).nullish(),
});

export const emptyInput = z.object({});
