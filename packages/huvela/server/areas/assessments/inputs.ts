/**
 * The shapes the `assessments` routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: every rule is checked by the commands. No input names a score, an
 * `allowed_uses` or a demo flag.
 */
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import { ADMINISTRATION_MODES, FEEDBACK_MODES, FEEDBACK_RULES, LOCALE_STATUSES, RIGHTS_BASES } from './schema';

const localized = (max: number) => z.record(z.string().min(2).max(12), z.string().max(max));
const locale = z.string().trim().min(2).max(12);
const answer = z.union([z.number(), z.string().max(5000), z.array(z.string().max(100)).max(50), z.null()]);
const answers = z.record(z.string().max(100), answer);
const notice = z.object({ hash: z.string().max(128), confirmed: z.boolean() });

export const empty = z.object({});

const factor = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
  name: localized(200),
  lowPole: localized(200),
  highPole: localized(200),
  sentences: z.tuple([localized(1000), localized(1000), localized(1000)]),
  items: z.array(z.object({ item: z.string().max(64), reverse: z.boolean() })).min(1).max(100),
});

export const instrumentInput = z.object({
  id: Id.schema.nullish(),
  code: z.string().trim().min(2).max(48),
  origin: z.enum(['organization', 'external_result']),
  name: localized(200),
  purpose: localized(2000),
  constructs: z.array(localized(200)).max(20).nullish(),
  credit: localized(1000).nullish(),
  rights: z.object({
    basis: z.enum(RIGHTS_BASES),
    licensor: z.string().trim().max(200).nullable(),
    licenceDocumentId: Id.schema.nullable(),
    validUntil: LocalDate.schema.nullable(),
    attestedOn: LocalDate.schema,
    storeItems: z.boolean(),
    apply: z.boolean(),
    report: z.boolean(),
  }),
  evidence: z.object({
    summary: localized(4000),
    references: z.array(z.string().trim().max(500)).max(30),
    populations: localized(2000),
    languages: z.array(locale).max(20),
    doesNotShow: localized(2000),
  }),
  locales: z.array(z.object({ locale, status: z.enum(LOCALE_STATUSES) })).min(1).max(10),
  conditions: z.object({ minutes: z.number().int().min(1).max(600), mode: z.enum(ADMINISTRATION_MODES), minimumAge: z.number().int().min(18).max(100) }),
  feedback: z.enum(FEEDBACK_RULES),
  validityMonths: z.number().int().min(1).max(120).nullish(),
  retakeMonths: z.number().int().min(0).max(120).nullish(),
  definition: z.object({
    instructions: localized(2000),
    scaleLabels: z.array(localized(200)).length(5),
    items: z.array(z.object({ id: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), text: localized(1000) })).min(1).max(200),
  }).nullish(),
  factors: z.array(factor).max(20).nullish(),
  disclaimer: localized(2000),
});

export const instrumentId = z.object({ id: Id.schema });

export const suspendInput = z.object({ id: Id.schema, reason: z.string().trim().min(1).max(500) });

export const reviewInput = z.object({
  instrumentId: Id.schema,
  locale,
  reviewers: z.array(z.string().trim().max(200)).length(2),
  reviewedOn: LocalDate.schema,
});

export const classificationInput = z.object({
  instrumentId: Id.schema,
  country: z.string().trim().length(2),
  status: z.string().trim().min(1).max(64),
  reference: z.string().trim().max(500).nullish(),
  authorisedModes: z.array(z.enum(ADMINISTRATION_MODES)).max(2).nullish(),
});

export const noticeQuery = z.object({ instrumentId: Id.schema, locale, applicationId: Id.schema.nullish() });

export const startInput = z.object({ instrumentId: Id.schema, locale, notice });

export const acceptInput = z.object({ applicationId: Id.schema, locale, notice });

export const applicationInput = z.object({ applicationId: Id.schema });

export const draftInput = z.object({ applicationId: Id.schema, answers, expectedVersion: z.number().int().min(0) });

export const completeInput = z.object({ applicationId: Id.schema, answers });

export const offerInput = z.object({
  instrumentId: Id.schema,
  personIds: z.array(Id.schema).min(1).max(500),
  professionalId: Id.schema.nullish(),
});

export const campaignQuery = z.object({ campaignId: Id.schema });

export const resultQuery = z.object({ resultId: Id.schema });

export const shareInput = z.object({
  resultId: Id.schema,
  recipient: z.object({ kind: z.string().max(32), personId: Id.schema.nullish() }),
  days: z.number().int().min(1).max(365).nullish(),
});

export const shareQuery = z.object({ shareId: Id.schema });

export const reflectionInput = z.object({ resultId: Id.schema, text: z.string().max(5000) });

export const externalResultInput = z.object({
  instrumentId: Id.schema,
  personId: Id.schema.nullish(),
  completedOn: LocalDate.schema,
  summary: z.string().max(5000),
  reportDocumentId: Id.schema.nullish(),
});

export const professionalInput = z.object({
  personId: Id.schema,
  council: z.string().trim().min(2).max(8),
  region: z.string().trim().min(1).max(16),
  number: z.string().trim().min(1).max(32),
  verifiedOn: LocalDate.schema,
});

export const feedbackSessionInput = z.object({ applicationId: Id.schema, heldOn: LocalDate.schema, mode: z.enum(FEEDBACK_MODES) });
