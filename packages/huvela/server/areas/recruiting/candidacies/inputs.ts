/**
 * The shapes the Candidacy, Talent Profile and Message routes accept, as zod schemas (the screens
 * mirror them in their forms). Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { MESSAGE_CHANNELS, MESSAGE_KINDS, MESSAGE_LOCALES } from '../messages/domain/render';
import { LANGUAGE_LEVELS, WORK_ARRANGEMENTS } from '../talent/domain/profile';
import { BULK_ACTIONS, MAX_BULK_ITEMS } from './domain/bulk';
import { CANDIDACY_ORIGINS, NOTE_VISIBILITIES, WITHDRAWAL_MEANS } from './domain/model';

const line = z.string().trim().max(200);
/** A flag of a query string: `true` or `false`. */
const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform(value => value === 'true')]);
const long = z.string().trim().max(4000);

export const byId = z.object({ id: Id.schema });
export const byOpening = z.object({ openingId: Id.schema });
export const byPerson = z.object({ personId: Id.schema });
export const byCandidacy = z.object({ candidacyId: Id.schema });
export const nothing = z.object({});

const newCandidate = z.object({ legalName: line, email: line.nullish(), phone: line.nullish() });

export const duplicatesQuery = z.object({ openingId: Id.schema, legalName: line, email: line.nullish(), phone: line.nullish() });

export const addInput = z.object({
  openingId: Id.schema,
  personId: Id.schema.nullish(),
  person: newCandidate.nullish(),
  duplicatesReviewed: z.boolean().optional(),
  origin: z.enum(CANDIDACY_ORIGINS).nullish(),
  source: line.nullish(),
  stageId: Id.schema.nullish(),
});

export const listQuery = z.object({
  openingId: Id.schema,
  state: z.enum(['active', 'closed', 'all']).optional(),
  stageId: Id.schema.optional(),
  notInformed: flag.optional(),
  overdue: flag.optional(),
  search: z.string().trim().max(120).optional(),
});

export const moveInput = z.object({ id: Id.schema, stageId: Id.schema, reason: long.nullish() });
export const closeInput = z.object({ id: Id.schema, reasonId: Id.schema, note: long.nullish() });
export const withdrawalInput = z.object({ id: Id.schema, means: z.enum(WITHDRAWAL_MEANS), reasonId: Id.schema.nullish(), note: long.nullish() });
export const reopenInput = z.object({ id: Id.schema, reason: long });
export const pastHireInput = z.object({ id: Id.schema, relationshipId: Id.schema, reason: long });
export const noteInput = z.object({ candidacyId: Id.schema, body: long, visibility: z.enum(NOTE_VISIBILITIES) });
export const retractInput = z.object({ id: Id.schema, reason: long });
export const holdInput = z.object({ id: Id.schema, reason: z.string().trim().max(500), reviewOn: LocalDate.schema.nullish() });
export const waitingInput = z.object({ id: Id.schema, waiting: z.boolean() });

export const bulkInput = z.object({
  action: z.enum(BULK_ACTIONS),
  items: z.array(z.object({ id: Id.schema, version: z.number().int().nonnegative().nullish() })).max(MAX_BULK_ITEMS),
  preview: z.boolean().optional(),
  stageId: Id.schema.nullish(),
  reason: long.nullish(),
  reasonId: Id.schema.nullish(),
  note: long.nullish(),
  reviewOn: LocalDate.schema.nullish(),
  templateId: Id.schema.nullish(),
  channel: z.enum(MESSAGE_CHANNELS).nullish(),
  tag: z.string().trim().max(60).nullish(),
});

const month = z.string().trim().max(7).nullish().transform(value => value ?? null);
const optionalLine = line.nullish().transform(value => value ?? null);

export const profileInput = z.object({
  personId: Id.schema,
  headline: line.nullish(),
  summary: z.string().trim().max(2000).nullish(),
  experience: z.array(z.object({ title: line, organization: optionalLine, from: month, to: month, description: z.string().trim().max(2000).nullish().transform(value => value ?? null) })).max(30).optional(),
  education: z.array(z.object({ course: line, institution: optionalLine, completedOn: month })).max(30).optional(),
  languages: z.array(z.object({ language: line, level: z.enum(LANGUAGE_LEVELS) })).max(30).optional(),
  links: z.array(z.object({ label: line, url: line })).max(30).optional(),
  preferences: z.object({
    availability: line.nullish(),
    noticePeriodDays: z.number().int().nullish(),
    relocation: z.boolean().nullish(),
    workArrangements: z.array(z.enum(WORK_ARRANGEMENTS)).max(3).nullish(),
  }).optional(),
});

export const tagsInput = z.object({ personId: Id.schema, tags: z.array(z.string().trim().max(60)).max(30) });
export const cvInput = z.object({ personId: Id.schema, file: z.object({ name: z.string().trim().max(200), content: z.string().max(8_000_000) }) });

export const prepareInput = z.object({
  candidacyId: Id.schema,
  templateId: Id.schema.nullish(),
  kind: z.enum(MESSAGE_KINDS).nullish(),
  subject: z.string().trim().max(200).nullish(),
  body: z.string().trim().max(8000).nullish(),
  channel: z.enum(MESSAGE_CHANNELS),
  expectsReply: z.boolean().optional(),
});

export const sentInput = z.object({
  id: Id.schema,
  sentAt: Instant.schema.nullish(),
  channel: z.enum(MESSAGE_CHANNELS).nullish(),
  evidenceDocumentId: Id.schema.nullish(),
});

export const cannotInformInput = z.object({ candidacyId: Id.schema, reason: long });
export const notInformedQuery = z.object({ openingId: Id.schema.optional() });

export const templateInput = z.object({
  id: Id.schema.nullish(),
  kind: z.enum(MESSAGE_KINDS).nullish(),
  name: z.string().trim().max(120).nullish(),
  active: z.boolean().optional(),
  locale: z.enum(MESSAGE_LOCALES).nullish(),
  subject: z.string().trim().max(200).nullish(),
  body: z.string().trim().max(8000).nullish(),
});

export const templatesQuery = z.object({ kind: z.enum(MESSAGE_KINDS).optional(), activeOnly: flag.optional() });
