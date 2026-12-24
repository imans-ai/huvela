/**
 * The shapes the hiring routes accept, as zod schemas. Shape only: the entry point checks every
 * rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { CASE_STATES, CLEARANCE_STATES, SECTION_OUTCOMES } from './domain/model';

const text = (max: number) => z.string().max(max).nullish();

export const nothing = z.object({});

export const byCase = z.object({ caseId: Id.schema });

/** `formalize` takes the case's id alone. */
export const formalizeInput = z.object({ caseId: Id.schema }).transform(value => value.caseId);

export const casesQuery = z.object({
  state: z.enum(CASE_STATES).optional(),
  legalEntityId: Id.schema.optional(),
  cleared: z.enum(CLEARANCE_STATES).optional(),
});

export const openInput = z.object({
  personId: Id.schema,
  relationshipId: Id.schema.nullish(),
});

export const submitSectionInput = z.object({
  caseId: Id.schema,
  section: z.string().min(1).max(120),
  values: z.record(z.string().max(60), z.string().max(2000).nullable()),
});

export const reviewSectionInput = z.object({
  caseId: Id.schema,
  section: z.string().min(1).max(120),
  outcome: z.enum(SECTION_OUTCOMES),
  reason: text(1000),
});

export const cancelInput = z.object({ caseId: Id.schema, reason: z.string().max(1000) });

/** A scanned file as the client sends it: its name and its bytes in base64. */
const upload = z.object({ name: z.string().min(1).max(200), content: z.string().min(1) });

export const externalSignatureInput = z.object({
  caseId: Id.schema,
  kitDocumentId: Id.schema,
  signerId: Id.schema.nullish(),
  signedDocument: z.object({ file: upload, title: text(200) }),
  signedOn: LocalDate.schema.nullish(),
  witnesses: z.array(z.string().min(1).max(200)).max(5).nullish(),
  note: text(1000),
});

export const clearanceQuery = z.object({ relationshipId: Id.schema, date: LocalDate.schema });
