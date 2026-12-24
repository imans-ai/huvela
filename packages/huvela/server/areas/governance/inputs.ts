/**
 * The shapes the governance routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../db/schema/columns';
import { ACCESS_KINDS } from '../../kernel/audit';
import { listOf, listOfIds, listOfText, listParams, periodParams } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { DISPOSAL_BATCH_STATES } from '../../kernel/privacy';
import { Instant, LocalDate } from '../../kernel/time';
import { CONSENT_GIVERS, CONSENT_MEANS } from './domain/consent';
import { INCIDENT_DUTIES, INCIDENT_STATES } from './domain/incidents';
import { REQUEST_CHANNELS, REQUEST_OUTCOMES, REQUEST_RIGHTS, REQUEST_STATES } from './domain/requests';
import { CHANNEL_ADDRESS_MAX, REFERRAL_STATES } from './ethics/domain/ethics';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const note = (max: number) => z.string().trim().max(max).nullish();

export const byId = z.object({ id: Id.schema });
export const nothing = z.object({});

const listFilter = { ...listParams, ...periodParams };

export const requestQuery = z.object({
  ...listFilter,
  state: listOf(REQUEST_STATES),
  right: listOf(REQUEST_RIGHTS),
  standing: listOf(['closed', 'overdue', 'due_soon', 'on_time', 'no_deadline']),
});

export const requestInput = z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  otherLegalEntityIds: z.array(Id.schema).max(20).nullish(),
  right: z.enum(REQUEST_RIGHTS),
  channel: z.enum(REQUEST_CHANNELS),
  receivedOn: LocalDate.schema.nullish(),
  details: note(4000),
});

export const closeInput = z.object({
  id: Id.schema,
  outcome: z.enum(REQUEST_OUTCOMES),
  answer: z.string().trim().max(8000),
});

export const consentQuery = z.object({
  ...listFilter,
  state: listOf(['given', 'withdrawn', 'expired']),
  purpose: listOfText,
});

export const consentInput = z.object({
  personId: Id.schema,
  legalEntityId: Id.schema,
  purpose: z.string().trim().min(1).max(64),
  means: z.enum(CONSENT_MEANS).optional(),
  acceptanceId: Id.schema.nullish(),
  evidenceDocumentId: Id.schema.nullish(),
  textVersionId: Id.schema.nullish(),
  givenBy: z.enum(CONSENT_GIVERS).optional(),
  guardian: z.object({ name: z.string().trim().min(1).max(200), relation: note(100) }).nullish(),
  givenAt: Instant.schema.nullish(),
  expiresOn: LocalDate.schema.nullish(),
});

export const locateInput = z.object({
  email: z.string().trim().max(320).nullish(),
  phone: z.string().trim().max(40).nullish(),
});

export const withdrawInput = z.object({ id: Id.schema, reason: note(2000) });

export const proofsQuery = z.object({ personId: Id.schema });

export const incidentQuery = z.object({
  ...listFilter,
  state: listOf(INCIDENT_STATES),
  dataClass: listOf(DATA_CLASSES),
});

export const incidentInput = z.object({
  legalEntityIds: z.array(Id.schema).min(1).max(20),
  title: z.string().trim().min(1).max(200),
  description: note(8000),
  detectedAt: Instant.schema,
  awareOn: LocalDate.schema.nullish(),
  dataClasses: z.array(z.enum(DATA_CLASSES)).max(DATA_CLASSES.length),
  subjectsAffected: z.number().int().min(0).nullish(),
});

export const assessInput = z.object({
  id: Id.schema,
  relevantRisk: z.boolean(),
  assessment: z.string().trim().max(8000),
});

export const communicationInput = z.object({
  id: Id.schema,
  to: z.enum(INCIDENT_DUTIES),
  on: LocalDate.schema,
});

const logFilter = {
  ...listParams,
  ...periodParams,
  actor: listOfText,
  personId: Id.schema.optional(),
};

export const auditQuery = z.object({
  ...logFilter,
  action: listOfText,
  subjectKind: z.string().trim().min(1).max(63).optional(),
  subjectId: Id.schema.optional(),
});

export const accessLogQuery = z.object({
  ...logFilter,
  dataClass: listOf(DATA_CLASSES),
  access: listOf(ACCESS_KINDS),
  reason: z.string().trim().max(2000),
});

export const chainQuery = z.object({
  from: z.coerce.number().int().min(1).optional(),
  to: z.coerce.number().int().min(1).optional(),
});

export const deliveriesQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).optional() });

export const holdsQuery = z.object({
  ...listFilter,
  state: listOf(['in_force', 'lifted']),
  legalEntityId: listOfIds,
});

export const holdInput = z.object({
  scope: z.object({
    personId: Id.schema.nullish(),
    legalEntityId: Id.schema.nullish(),
    activity: z.string().trim().max(120).nullish(),
  }),
  reason: z.string().trim().max(2000),
});

export const liftInput = z.object({ id: Id.schema, reason: z.string().trim().max(2000) });

export const batchesQuery = z.object({
  ...listFilter,
  state: listOf(DISPOSAL_BATCH_STATES),
});

export const approveInput = z.object({ batchId: Id.schema, reason: note(2000) });

export const registryQuery = z.object({ on: LocalDate.schema.optional() });

export const registryListQuery = z.object({
  ...listParams,
  purposeMatches: listOfText,
  module: listOfText,
  dataClass: listOf(DATA_CLASSES),
  legalBasis: listOfText,
  awaiting: flag,
});

export const overlayInput = z.object({
  legalEntityId: Id.schema,
  activity: z.string().trim().min(1).max(120),
  from: LocalDate.schema,
  controller: note(300),
  privacyOfficer: note(300),
  recipients: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  legalBasisNotes: note(2000),
  retentionMonths: z.number().int().min(0).max(1200).nullish(),
  reason: note(2000),
});

export const ethicsChannelInput = z.object({
  address: z.string().trim().max(CHANNEL_ADDRESS_MAX),
  receiving: z.boolean(),
});

export const ethicsReferralQuery = z.object({ states: listOf(REFERRAL_STATES) });
