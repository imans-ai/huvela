/**
 * The shapes the offboarding routes accept, as zod schemas. Shape only: the entry point checks
 * every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { TERMINATION_INITIATORS, TERMINATION_MODALITIES } from '../../people';
import { ACKNOWLEDGEMENTS, CASE_STATES, COMMUNICATION_MODES, EXIT_OUTCOMES, HANDOVER_STATES, REDUCED_HOURS_OPTIONS, REGIMES, REHIRE_CATEGORIES } from './domain/model';

const text = (max: number) => z.string().max(max).nullish();

export const byCase = z.object({ caseId: Id.schema });

export const casesQuery = z.object({
  state: z.enum(CASE_STATES).optional(),
  legalEntityId: Id.schema.optional(),
});

export const requestInput = z.object({
  relationshipId: Id.schema,
  modality: z.enum(TERMINATION_MODALITIES),
  proposedLastDay: LocalDate.schema.nullish(),
  justification: text(2000),
});

export const openInput = z.object({
  caseId: Id.schema.nullish(),
  relationshipId: Id.schema.nullish(),
  modality: z.enum(TERMINATION_MODALITIES).nullish(),
  reasonCode: text(120),
  initiator: z.enum(TERMINATION_INITIATORS).nullish(),
  regime: z.enum(REGIMES).nullish(),
  proposedLastDay: LocalDate.schema.nullish(),
  justification: text(2000),
});

const plan = {
  caseId: Id.schema,
  givenAt: Instant.schema.nullish(),
  regime: z.enum(REGIMES).nullish(),
  requestedLastDay: LocalDate.schema.nullish(),
  reducedHoursOption: z.enum(REDUCED_HOURS_OPTIONS).nullish(),
  announceFrom: LocalDate.schema.nullish(),
};

export const planInput = z.object(plan);

export const reviseInput = z.object({ ...plan, modality: z.enum(TERMINATION_MODALITIES).nullish() });

export const attestInput = z.object({ caseId: Id.schema, source: z.string().min(1).max(120), code: z.string().min(1).max(120), statement: z.string().max(1000) });

export const needToKnowInput = z.object({ caseId: Id.schema, personId: Id.schema });

export const communicationInput = z.object({
  caseId: Id.schema,
  communicatedAt: Instant.schema,
  mode: z.enum(COMMUNICATION_MODES),
  byPersonId: Id.schema.nullish(),
  witnesses: z.array(z.string().max(200)).max(5).nullish(),
  noticeDocumentVersionId: Id.schema.nullish(),
  acknowledgement: z.enum(ACKNOWLEDGEMENTS),
});

export const withdrawInput = z.object({ caseId: Id.schema, reason: z.string().max(1000) });

export const handoverInput = z.object({
  caseId: Id.schema,
  items: z.array(z.object({
    id: Id.schema.nullish(),
    topic: z.string().max(200),
    description: text(2000),
    successorPersonId: Id.schema.nullish(),
    state: z.enum(HANDOVER_STATES),
    dueOn: LocalDate.schema.nullish(),
  })).max(50),
});

export const offerExitInput = z.object({ caseId: Id.schema, interviewerPersonId: Id.schema.nullish(), scheduledOn: LocalDate.schema.nullish() });

export const recordExitInput = z.object({
  caseId: Id.schema,
  outcome: z.enum(EXIT_OUTCOMES),
  heldOn: LocalDate.schema.nullish(),
  notes: text(4000),
  departureFactors: z.array(z.string().max(60)).max(20).nullish(),
});

export const rehireNoteInput = z.object({ caseId: Id.schema, category: z.enum(REHIRE_CATEGORIES), note: z.string().max(1000), expiresOn: LocalDate.schema.nullish() });

export const confirmRehireInput = z.object({ noteId: Id.schema });

export const noticeFactsQuery = z.object({ relationshipId: Id.schema });
