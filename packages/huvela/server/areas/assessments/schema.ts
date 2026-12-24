/**
 * Tables of the `assessments` area (ADR 0133), in the `huvela`
 * schema (ADR 0013), each with the area's prefix `assessments_`. Re-exported by
 * `server/db/schema/index.ts`. Only this area reads or writes them; other modules ask its entry
 * point.
 *
 * - `assessments_instrument`: one Assessment Instrument of the catalogue, `draft → available →
 *   suspended | retired`, with the version on offer and the identified Collection its Applications
 *   are Admissions of (the questionnaire kernel's; no foreign key across modules).
 * - `assessments_instrument_version`: an immutable version: name, purpose, constructs, rights,
 *   evidence, locales with their translation status, conditions, `allowed_uses` (fixed to
 *   `development` by a check), the feedback rule, validity and re-take interval, the items and the
 *   factors scored from them, and the fixed disclaimer per locale.
 * - `assessments_translation_review`: a recorded review of one locale of a version (forward and back
 *   translation by two reviewers); insert-only. A locale whose translation has none is not offered.
 * - `assessments_classification`: the classification of an instrument in one country, recorded by a
 *   registered professional; insert-only, the latest wins.
 * - `assessments_professional`: a Person registered as an assessment professional, with their
 *   council registration and who verified it.
 * - `assessments_campaign`: an offer of an instrument version to a list of people; its owner sees
 *   totals only.
 * - `assessments_application`: one Person taking one instrument, from the offer to the result; the
 *   Acceptance of the notice is recorded on it (hash of the text shown, locale, instant).
 * - `assessments_result`: the result of an Application: per factor the score (Data Class
 *   `performance`), or, for an external result, a report Document and a summary text with no number.
 *   A deleted result keeps its row as a stub without scores, so the re-take interval survives.
 * - `assessments_feedback_session`: that a Feedback Session happened (who, when, mode), never what was
 *   said; insert-only.
 * - `assessments_share` and `assessments_share_view`: a Result Share to one named Person, and each
 *   view through it (insert-only), shown to the Person who shared.
 * - `assessments_reflection`: the Person's own reflection on a result.
 *
 * People, relationships, Legal Entities, Documents and the questionnaire's Collections belong to
 * other modules: their ids carry no foreign key and are checked through those modules' entry points.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';

/** A text per locale (`pt-br`, `en`, `es`). */
export type LocalizedText = Readonly<Record<string, string>>;

export const INSTRUMENT_ORIGINS = ['shipped', 'organization', 'external_result'] as const;
export type InstrumentOrigin = (typeof INSTRUMENT_ORIGINS)[number];

export const INSTRUMENT_STATES = ['draft', 'available', 'suspended', 'retired'] as const;
export type InstrumentState = (typeof INSTRUMENT_STATES)[number];

export const RIGHTS_BASES = ['own_work', 'licence', 'public_domain'] as const;
export type RightsBasis = (typeof RIGHTS_BASES)[number];

export const ADMINISTRATION_MODES = ['self_administered', 'supervised'] as const;
export type AdministrationMode = (typeof ADMINISTRATION_MODES)[number];

export const FEEDBACK_RULES = ['optional', 'required'] as const;
export type FeedbackRule = (typeof FEEDBACK_RULES)[number];

/** The only use this version of the product allows (ADR 0133); the column's check refuses any other. */
export const ALLOWED_USES = ['development'] as const;

/** `source`: the language the instrument was written in; `translated`: offered only after a recorded review. */
export const LOCALE_STATUSES = ['source', 'translated'] as const;
export type LocaleStatus = (typeof LOCALE_STATUSES)[number];

export const APPLICATION_STATES = ['offered', 'accepted', 'declined', 'expired', 'in_progress', 'completed', 'deleted'] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

export const RESULT_STATES = ['awaiting_feedback', 'available', 'deleted'] as const;
export type ResultState = (typeof RESULT_STATES)[number];

export const RESULT_ORIGINS = ['computed', 'external'] as const;
export type ResultOrigin = (typeof RESULT_ORIGINS)[number];

export const FEEDBACK_MODES = ['in_person', 'remote'] as const;
export type FeedbackMode = (typeof FEEDBACK_MODES)[number];

export const SHARE_END_REASONS = ['revoked', 'result_deleted', 'manager_changed'] as const;
export type ShareEndReason = (typeof SHARE_END_REASONS)[number];

/** Who holds the rights to an instrument, and what they cover. */
export interface StoredRights {
  readonly basis: RightsBasis;
  readonly licensor: string | null;
  readonly licenceDocumentId: string | null;
  /** The last day the licence covers; none for own work and the public domain. */
  readonly validUntil: string | null;
  readonly attestedBy: string;
  readonly attestedOn: string;
  readonly storeItems: boolean;
  readonly apply: boolean;
  readonly report: boolean;
}

export interface StoredEvidence {
  readonly summary: LocalizedText;
  readonly references: readonly string[];
  readonly populations: LocalizedText;
  readonly languages: readonly string[];
  /** What the instrument does not show, in words. */
  readonly doesNotShow: LocalizedText;
}

export interface StoredLocale {
  readonly locale: string;
  readonly status: LocaleStatus;
}

export interface StoredConditions {
  readonly minutes: number;
  readonly mode: AdministrationMode;
  readonly minimumAge: number;
}

/** One item: a statement the Person rates on the instrument's scale. */
export interface StoredItem {
  readonly id: string;
  readonly text: LocalizedText;
}

export interface StoredDefinition {
  readonly instructions: LocalizedText;
  /** The labels of the scale's points, lowest first; the scale runs from 1. */
  readonly scaleLabels: readonly LocalizedText[];
  readonly items: readonly StoredItem[];
}

/** A factor: the mean of its keyed items, reverse-keyed ones read from the other end of the scale. */
export interface StoredFactor {
  readonly code: string;
  readonly name: LocalizedText;
  /** The two ends of the line, worded as equally valued. */
  readonly lowPole: LocalizedText;
  readonly highPole: LocalizedText;
  /** One descriptive sentence per third of the line, lowest first. */
  readonly sentences: readonly [LocalizedText, LocalizedText, LocalizedText];
  readonly items: readonly { readonly item: string; readonly reverse: boolean }[];
}

/** One factor's score of a computed result. */
export interface StoredScore {
  readonly factor: string;
  readonly score: number;
}

export const assessmentsInstrument = tenantTable('assessments_instrument', {
  /** snake_case, unique per Organization; the Questionnaire key is `assessments.<code>`. */
  code: text('code').notNull(),
  origin: enumColumn('origin', INSTRUMENT_ORIGINS).notNull(),
  state: enumColumn('state', INSTRUMENT_STATES).notNull().default('draft'),
  latestVersionId: idColumn('latest_version_id'),
  availableVersionId: idColumn('available_version_id'),
  /** The questionnaire kernel's identified Collection of the version on offer. */
  collectionId: idColumn('collection_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('assessments_instrument_code_unique').on(table.organizationId, table.code),
]);

export const assessmentsInstrumentVersion = tenantTable('assessments_instrument_version', {
  instrumentId: idColumn('instrument_id').notNull(),
  number: integer('number').notNull(),
  name: jsonb('name').$type<LocalizedText>().notNull(),
  purpose: jsonb('purpose').$type<LocalizedText>().notNull(),
  constructs: jsonb('constructs').$type<readonly LocalizedText[]>().notNull().default([]),
  credit: jsonb('credit').$type<LocalizedText>().notNull().default({}),
  rights: jsonb('rights').$type<StoredRights>().notNull(),
  evidence: jsonb('evidence').$type<StoredEvidence>().notNull(),
  locales: jsonb('locales').$type<readonly StoredLocale[]>().notNull(),
  conditions: jsonb('conditions').$type<StoredConditions>().notNull(),
  allowedUses: jsonb('allowed_uses').$type<readonly (typeof ALLOWED_USES)[number][]>().notNull().default(['development']),
  feedback: enumColumn('feedback', FEEDBACK_RULES).notNull(),
  validityMonths: integer('validity_months').notNull(),
  retakeMonths: integer('retake_months').notNull(),
  definition: jsonb('definition').$type<StoredDefinition>(),
  factors: jsonb('factors').$type<readonly StoredFactor[]>().notNull().default([]),
  scoringVersion: integer('scoring_version').notNull().default(1),
  disclaimer: jsonb('disclaimer').$type<LocalizedText>().notNull(),
  /** The questionnaire kernel's version published from `definition`. */
  questionnaireVersionId: idColumn('questionnaire_version_id'),
  savedAt: instantColumn('saved_at').notNull(),
  savedBy: classified(text('saved_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.instrumentId, assessmentsInstrument),
  unique('assessments_instrument_version_number_unique').on(table.organizationId, table.instrumentId, table.number),
  check('assessments_instrument_version_allowed_uses_check', sql`"allowed_uses" = '["development"]'::jsonb`),
  check('assessments_instrument_version_months_check', sql`"validity_months" between 1 and 120 and "retake_months" between 0 and 120`),
]);

export const assessmentsTranslationReview = tenantTable('assessments_translation_review', {
  instrumentVersionId: idColumn('instrument_version_id').notNull(),
  locale: text('locale').notNull(),
  /** The two reviewers (forward and back translation), by name. */
  reviewers: classified(jsonb('reviewers').$type<readonly string[]>().notNull(), 'directory'),
  reviewedOn: localDateColumn('reviewed_on').notNull(),
  /** A fictional review of the demo story, shown as such. */
  demo: boolean('demo').notNull().default(false),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.instrumentVersionId, assessmentsInstrumentVersion),
  index('assessments_translation_review_version_idx').on(table.organizationId, table.instrumentVersionId, table.locale),
]);

export const assessmentsProfessional = tenantTable('assessments_professional', {
  personId: idColumn('person_id').notNull(),
  /** The professional council (`CRP` in Brazil). */
  council: classified(text('council').notNull(), 'directory'),
  region: classified(text('region').notNull(), 'directory'),
  number: classified(text('number').notNull(), 'directory'),
  verifiedBy: classified(text('verified_by').notNull(), 'directory'),
  verifiedOn: localDateColumn('verified_on').notNull(),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('assessments_professional_person_unique').on(table.organizationId, table.personId),
]);

export const assessmentsClassification = tenantTable('assessments_classification', {
  instrumentId: idColumn('instrument_id').notNull(),
  /** ISO 3166-1 alpha-2. */
  country: text('country').notNull(),
  /** A status the country's pack declares (`psychological_test`, `not_psychological_test`, `unclassified` in Brazil). */
  status: text('status').notNull(),
  /** The SATEPSI reference, or the Organization's own reference for its position. */
  reference: text('reference'),
  /** The modes the classification authorises, for a psychological test. */
  authorisedModes: jsonb('authorised_modes').$type<readonly AdministrationMode[]>().notNull().default([]),
  professionalId: idColumn('professional_id').notNull(),
  recordedOn: localDateColumn('recorded_on').notNull(),
  demo: boolean('demo').notNull().default(false),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.instrumentId, assessmentsInstrument),
  reference(table.professionalId, assessmentsProfessional),
  index('assessments_classification_instrument_idx').on(table.organizationId, table.instrumentId, table.country),
]);

export const assessmentsCampaign = tenantTable('assessments_campaign', {
  instrumentId: idColumn('instrument_id').notNull(),
  instrumentVersionId: idColumn('instrument_version_id').notNull(),
  professionalId: idColumn('professional_id'),
  invited: integer('invited').notNull(),
  offeredAt: instantColumn('offered_at').notNull(),
  offeredBy: classified(text('offered_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.instrumentId, assessmentsInstrument),
  reference(table.instrumentVersionId, assessmentsInstrumentVersion),
  reference(table.professionalId, assessmentsProfessional),
]);

export const assessmentsApplication = tenantTable('assessments_application', {
  personId: idColumn('person_id').notNull(),
  instrumentId: idColumn('instrument_id').notNull(),
  instrumentVersionId: idColumn('instrument_version_id').notNull(),
  campaignId: idColumn('campaign_id'),
  professionalId: idColumn('professional_id'),
  state: enumColumn('state', APPLICATION_STATES).notNull(),
  locale: text('locale'),
  /** The hash of the notice text the Person accepted, and when (the Acceptance of the notice). */
  noticeHash: text('notice_hash'),
  noticeAcceptedAt: instantColumn('notice_accepted_at'),
  collectionId: idColumn('collection_id'),
  admissionId: idColumn('admission_id'),
  offeredAt: instantColumn('offered_at'),
  /** An offer expires silently on this day if nobody accepted it. */
  expiresOn: localDateColumn('expires_on'),
  completedAt: instantColumn('completed_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.instrumentId, assessmentsInstrument),
  reference(table.instrumentVersionId, assessmentsInstrumentVersion),
  reference(table.campaignId, assessmentsCampaign),
  reference(table.professionalId, assessmentsProfessional),
  index('assessments_application_person_idx').on(table.organizationId, table.personId, table.instrumentId),
  index('assessments_application_campaign_idx').on(table.organizationId, table.campaignId),
]);

export const assessmentsResult = tenantTable('assessments_result', {
  applicationId: idColumn('application_id').notNull(),
  personId: idColumn('person_id').notNull(),
  instrumentId: idColumn('instrument_id').notNull(),
  instrumentVersionId: idColumn('instrument_version_id').notNull(),
  origin: enumColumn('origin', RESULT_ORIGINS).notNull(),
  state: enumColumn('state', RESULT_STATES).notNull(),
  scores: classified(jsonb('scores').$type<readonly StoredScore[]>(), 'performance'),
  scoringVersion: integer('scoring_version'),
  locale: text('locale'),
  completedOn: localDateColumn('completed_on').notNull(),
  validUntil: localDateColumn('valid_until').notNull(),
  summary: classified(text('summary'), 'performance'),
  reportDocumentId: classified(idColumn('report_document_id'), 'performance'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  deletedAt: instantColumn('deleted_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.applicationId, assessmentsApplication),
  reference(table.instrumentId, assessmentsInstrument),
  reference(table.instrumentVersionId, assessmentsInstrumentVersion),
  unique('assessments_result_application_unique').on(table.organizationId, table.applicationId),
  index('assessments_result_person_idx').on(table.organizationId, table.personId),
]);

export const assessmentsFeedbackSession = tenantTable('assessments_feedback_session', {
  applicationId: idColumn('application_id').notNull(),
  professionalId: idColumn('professional_id').notNull(),
  heldOn: localDateColumn('held_on').notNull(),
  mode: enumColumn('mode', FEEDBACK_MODES).notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.applicationId, assessmentsApplication),
  reference(table.professionalId, assessmentsProfessional),
]);

export const assessmentsShare = tenantTable('assessments_share', {
  resultId: idColumn('result_id').notNull(),
  /** The Person who shared (the result's). */
  personId: idColumn('person_id').notNull(),
  recipientPersonId: idColumn('recipient_person_id').notNull(),
  /** For a share to "my manager": the sharer's relationship whose manager the recipient was. */
  managerOfRelationshipId: idColumn('manager_of_relationship_id'),
  startsOn: localDateColumn('starts_on').notNull(),
  /** The first day the share no longer opens the result. */
  expiresOn: localDateColumn('expires_on').notNull(),
  endedAt: instantColumn('ended_at'),
  endReason: enumColumn('end_reason', SHARE_END_REASONS),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.resultId, assessmentsResult),
  index('assessments_share_recipient_idx').on(table.organizationId, table.recipientPersonId),
  index('assessments_share_result_idx').on(table.organizationId, table.resultId),
  check('assessments_share_dates_check', sql`"expires_on" > "starts_on"`),
]);

export const assessmentsShareView = tenantTable('assessments_share_view', {
  shareId: idColumn('share_id').notNull(),
  viewedAt: instantColumn('viewed_at').notNull(),
}, (table, { reference }) => [
  reference(table.shareId, assessmentsShare),
  index('assessments_share_view_share_idx').on(table.organizationId, table.shareId),
]);

export const assessmentsReflection = tenantTable('assessments_reflection', {
  resultId: idColumn('result_id').notNull(),
  personId: idColumn('person_id').notNull(),
  text: classified(text('text').notNull(), 'performance'),
  savedAt: instantColumn('saved_at').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.resultId, assessmentsResult),
  unique('assessments_reflection_result_unique').on(table.organizationId, table.resultId),
]);
