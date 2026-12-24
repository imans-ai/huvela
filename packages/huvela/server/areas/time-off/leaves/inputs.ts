/**
 * The shapes the `leaves` group's routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: the group checks the rules and names the field at fault.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { CERTIFICATE_DECISIONS, CERTIFICATE_REVIEW_STATES, RETURN_CASE_REASONS, RETURN_CASE_STATES } from './domain/vocabulary';
import { BENEFIT_STATES, DENIAL_OUTCOMES, FITNESS_ANSWERS, PARENTAL_EVENTS, PARENT_ROLES } from './ports';

/** A file as the screens send it: its name and its bytes in base64 (5 MB at most once decoded). */
const file = z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(1).max(7_200_000),
});

const certificateFacts = {
  issuedOn: LocalDate.schema.nullish(),
  daysRecommended: z.number().int().min(0).max(730).nullish(),
  periodFrom: LocalDate.schema.nullish(),
  periodTo: LocalDate.schema.nullish(),
  issuerName: z.string().max(200).nullish(),
  issuerRegistration: z.string().max(60).nullish(),
};

export const nothing = z.object({});
export const absenceRef = z.object({ absenceId: Id.schema });
export const certificateRef = z.object({ certificateId: Id.schema });

export const submitMineInput = z.object({
  absenceId: Id.schema.nullish(),
  relationshipId: Id.schema.nullish(),
  startsOn: LocalDate.schema.nullish(),
  endsOn: LocalDate.schema.nullish(),
  workAccident: z.boolean().optional(),
  file: file.nullish(),
  ...certificateFacts,
});

export const submitInput = z.object({
  relationshipId: Id.schema,
  absenceId: Id.schema.nullish(),
  file: file.nullish(),
  submittedBy: z.enum(['hr', 'manager']),
  ...certificateFacts,
});

export const reviewInput = z.object({
  certificateId: Id.schema,
  decision: z.enum(CERTIFICATE_DECISIONS),
  note: z.string().max(1000).nullish(),
  absenceId: Id.schema.nullish(),
  ...certificateFacts,
});

export const openFileInput = z.object({ certificateId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const queueQuery = z.object({ state: z.enum(['open', ...CERTIFICATE_REVIEW_STATES]).optional() });

export const clinicalInput = z.object({
  absenceId: Id.schema,
  diagnosisCode: z.string().max(20).nullable(),
  diagnosisAuthorised: z.boolean(),
});

export const continuationInput = z.object({ absenceId: Id.schema, continuesAbsenceId: Id.schema.nullable() });

export const benefitStepInput = z.object({
  benefitCaseId: Id.schema,
  state: z.enum(BENEFIT_STATES),
  protocol: z.string().max(80).nullish(),
  requestedOn: LocalDate.schema.nullish(),
  decidedOn: LocalDate.schema.nullish(),
  grantedFrom: LocalDate.schema.nullish(),
  grantedUntil: LocalDate.schema.nullish(),
  ceasedOn: LocalDate.schema.nullish(),
  denialOutcome: z.enum(DENIAL_OUTCOMES).nullish(),
  note: z.string().max(1000).nullish(),
  evidence: file.nullish(),
});

export const openReturnCaseInput = z.object({
  absenceId: Id.schema,
  reason: z.enum(RETURN_CASE_REASONS),
  fitness: z.enum(FITNESS_ANSWERS).nullish(),
  note: z.string().max(1000).nullish(),
});

export const updateReturnCaseInput = z.object({
  returnCaseId: Id.schema,
  state: z.enum(RETURN_CASE_STATES),
  fitness: z.enum(FITNESS_ANSWERS).nullish(),
  decidedOn: LocalDate.schema.nullish(),
  note: z.string().max(1000).nullish(),
});

const parental = {
  relationshipId: Id.schema,
  event: z.enum(PARENTAL_EVENTS),
  role: z.enum(PARENT_ROLES),
  expectedOn: LocalDate.schema.nullish(),
  eventOn: LocalDate.schema.nullish(),
  leaveStart: LocalDate.schema,
  extensionRequested: z.boolean().optional(),
  hospitalisationFrom: LocalDate.schema.nullish(),
  dischargedOn: LocalDate.schema.nullish(),
  note: z.string().max(1000).nullish(),
};

export const parentalPreviewInput = z.object(parental);

export const parentalInput = z.object({
  ...parental,
  evidence: file.nullish(),
  previewToken: z.string().max(200).nullish(),
  collision: z.object({ resolution: z.literal('interrupt'), reason: z.string().trim().min(1).max(500) }).nullish(),
});

export const parentalEventInput = z.object({
  parentalLeaveId: Id.schema,
  eventOn: LocalDate.schema.nullish(),
  hospitalisationFrom: LocalDate.schema.nullish(),
  dischargedOn: LocalDate.schema.nullish(),
  previewToken: z.string().max(200).nullish(),
});

export const pregnancyNoticeInput = z.object({
  relationshipId: Id.schema.nullish(),
  confirmedOn: LocalDate.schema,
  expectedOn: LocalDate.schema.nullish(),
  note: z.string().max(1000).nullish(),
});

export const protectionDecisionInput = z.object({ protectionFactId: Id.schema, note: z.string().max(1000).nullish() });
export const protectionDismissInput = z.object({ protectionFactId: Id.schema, note: z.string().trim().min(1).max(1000) });

export const protectionsQuery = z.object({ relationshipId: Id.schema, date: LocalDate.schema.nullish() });

export const casesQuery = z.object({
  filter: z.enum(['open', 'benefit_due', 'return_due', 'return_cases', 'all']).optional(),
  legalEntityId: Id.schema.nullish(),
});

export const reportableQuery = z.object({ legalEntityId: Id.schema, from: LocalDate.schema, to: LocalDate.schema });

export const capCheckInput = z.object({
  relationshipId: Id.schema,
  typeCode: z.string().min(1).max(80),
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  mode: z.enum(['record', 'request']),
  excludeAbsenceId: Id.schema.nullish(),
});
export const peopleQuery = z.object({ text: z.string().max(100) });
