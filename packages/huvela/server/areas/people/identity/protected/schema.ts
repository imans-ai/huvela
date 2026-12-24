/**
 * Tables of operation group `identity/protected` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * Three separate records of protected characteristics, each class `protected`, never linked to one
 * another and never shown to a manager:
 *
 * - `people_statutory_declaration`: what a Country Pack requires an employer to declare (race and
 *   disability for the Brazilian filings), one field per row, for one Legal Entity: the value from
 *   the pack's table or `declined`, the source (`self`: the person declared it; `transcribed`: HR
 *   read it from a document) and the day it was declared. A new declaration supersedes the
 *   current one; history is kept.
 * - `people_self_identification`: the person's Voluntary Self-identification for diversity, one
 *   row per question, each `not_asked`, `declined` or a value. Written only by the person, read
 *   individually only by the person (and by the privacy officer inside a data-subject export).
 * - `people_quota_eligibility`: a dated determination of eligibility for a quota at one Legal
 *   Entity: status, basis, assessor, assessed on, valid until and a reference to evidence in a
 *   Document of a health class. No clinical text is stored here.
 * - `people_protected_release`: the Composition Releases of `protectedAggregate`, with the Release
 *   Ledger (below).
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';
import { peoplePerson } from '../persons/schema';

const column = (name: string) => sql.identifier(name);

export const DECLARATION_ANSWERS = ['value', 'declined'] as const;
export type DeclarationAnswer = (typeof DECLARATION_ANSWERS)[number];

export const DECLARATION_SOURCES = ['self', 'transcribed'] as const;
export type DeclarationSource = (typeof DECLARATION_SOURCES)[number];

export const SELF_IDENTIFICATION_QUESTIONS = ['gender_identity', 'sexual_orientation', 'race', 'disability'] as const;
export type SelfIdentificationQuestion = (typeof SELF_IDENTIFICATION_QUESTIONS)[number];

export const SELF_IDENTIFICATION_ANSWERS = ['not_asked', 'declined', 'value'] as const;
export type SelfIdentificationAnswer = (typeof SELF_IDENTIFICATION_ANSWERS)[number];

export const QUOTA_KINDS = ['disability'] as const;
export type QuotaKind = (typeof QUOTA_KINDS)[number];

export const QUOTA_STATUSES = ['pending', 'eligible', 'not_eligible', 'expired'] as const;
export type QuotaStatus = (typeof QUOTA_STATUSES)[number];

/** The administrative qualification, never a diagnosis or how the evidence was obtained. */
export const QUOTA_BASES = ['certified_disability', 'rehabilitated'] as const;
export type QuotaBasis = (typeof QUOTA_BASES)[number];
export const QUOTA_SOURCES = ['quota_assessment', 'transcribed'] as const;
export type QuotaSource = (typeof QUOTA_SOURCES)[number];

export const peopleStatutoryDeclaration = tenantTable('people_statutory_declaration', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The pack whose fields and table the declaration follows. */
  pack: text('pack').notNull(),
  /** The pack's field code (`race`, `disability`). */
  field: text('field').notNull(),
  ...classified({
    answer: enumColumn('answer', DECLARATION_ANSWERS).notNull(),
    /** A code of the field's table; `null` when declined. */
    value: text('value'),
  }, 'protected'),
  source: enumColumn('source', DECLARATION_SOURCES).notNull(),
  declaredOn: localDateColumn('declared_on').notNull(),
  supersededAt: instantColumn('superseded_at'),
  supersededById: idColumn('superseded_by_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_statutory_declaration_value_check', sql`(${column('answer')} = 'value') = (${column('value')} is not null)`),
  uniqueIndex('people_statutory_declaration_current')
    .on(table.organizationId, table.personId, table.legalEntityId, table.field)
    .where(sql`${column('superseded_at')} is null`),
  index('people_statutory_declaration_person_idx').on(table.organizationId, table.personId),
]);

export const peopleSelfIdentification = tenantTable('people_self_identification', {
  personId: idColumn('person_id').notNull(),
  question: enumColumn('question', SELF_IDENTIFICATION_QUESTIONS).notNull(),
  ...classified({
    answer: enumColumn('answer', SELF_IDENTIFICATION_ANSWERS).notNull(),
    /** A code of the question's options; `null` unless answered. */
    value: text('value'),
  }, 'protected'),
  answeredAt: instantColumn('answered_at').notNull(),
  /** Set when the person withdrew their consent: the answers were cleared at once. */
  withdrawnAt: instantColumn('withdrawn_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_self_identification_value_check', sql`(${column('answer')} = 'value') = (${column('value')} is not null)`),
  uniqueIndex('people_self_identification_question_unique').on(table.organizationId, table.personId, table.question),
]);

export const peopleQuotaEligibility = tenantTable('people_quota_eligibility', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  quota: enumColumn('quota', QUOTA_KINDS).notNull(),
  ...classified({
    status: enumColumn('status', QUOTA_STATUSES).notNull(),
    basis: enumColumn('basis', QUOTA_BASES),
    source: enumColumn('source', QUOTA_SOURCES),
    /** Opaque reference: the assessment and its clinical report belong to occupational health. */
    assessmentId: idColumn('assessment_id'),
    /** The professional who assessed it: a Person of the Organization, or a name. */
    assessorPersonId: idColumn('assessor_person_id'),
    assessorName: text('assessor_name'),
    assessorCouncil: text('assessor_council'),
    assessorRegistration: text('assessor_registration'),
    assessedOn: localDateColumn('assessed_on').notNull(),
    /** The last day it holds; `null`: no end. */
    validUntil: localDateColumn('valid_until'),
    /** A Document of a health class holding the evidence; the clinical content stays there. */
    evidenceDocumentId: idColumn('evidence_document_id'),
    verifiedAt: instantColumn('verified_at'),
  }, 'protected'),
  supersededAt: instantColumn('superseded_at'),
  supersededById: idColumn('superseded_by_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_quota_eligibility_validity_check', sql`${column('valid_until')} is null or ${column('valid_until')} >= ${column('assessed_on')}`),
  uniqueIndex('people_quota_eligibility_current')
    .on(table.organizationId, table.personId, table.legalEntityId, table.quota)
    .where(sql`${column('superseded_at')} is null`),
  index('people_quota_eligibility_person_idx').on(table.organizationId, table.personId),
]);

// ---------------------------------------------------------------------------------------------
// Composition Releases and the Release Ledger (ADR 0161, ADR 0063).

/** The closed purposes of `protectedAggregate`: adding one is a code change (ADR 0063). */
export const PROTECTED_PURPOSES = ['workforce_composition', 'workforce_flows', 'recruiting_funnel'] as const;
export type ProtectedPurpose = (typeof PROTECTED_PURPOSES)[number];

/** The Standard Scopes a release is computed for (an Establishment or a unit wait, see the closing notes). */
export const RELEASE_SCOPE_KINDS = ['organization', 'legal_entity'] as const;
export type ReleaseScopeKind = (typeof RELEASE_SCOPE_KINDS)[number];

/** The flows of `workforce_flows`: hires and exits over a closed year. */
export const RELEASE_FLOWS = ['hires', 'exits'] as const;
export type ReleaseFlow = (typeof RELEASE_FLOWS)[number];

/**
 * What a request for a period got: `released` (cells, some hidden), `insufficient` (the total was
 * hidden, so everything is), `stands` (the population changed by none or by fewer Persons than
 * the minimum, so the earlier release stands), `withheld` (the scope differs from its parent by
 * fewer Persons than the minimum in some category).
 */
export const RELEASE_OUTCOMES = ['released', 'insufficient', 'stands', 'withheld'] as const;
export type ReleaseOutcome = (typeof RELEASE_OUTCOMES)[number];

/** One stored cell of a release: its values, the decision and, only when shown, the count. */
export interface StoredReleaseCell {
  /** The protected category; `null`: every category. */
  readonly category: string | null;
  /** The value of the open dimension; `null`: every value (or no open dimension). */
  readonly by: string | null;
  readonly decision: 'shown' | 'hidden';
  readonly reason: string | null;
  readonly count: number | null;
}

/**
 * `people_protected_release`: one row per purpose, series (scope, dimension, open dimension and
 * flow) and period, written once and never recomputed. A row of its own population carries the
 * Release Ledger's part (the sorted Person ids it counted, class `employment`; no protected value)
 * and the suppressed cells (aggregates of class `protected`); a row that `stands` names the
 * release that stands instead and carries neither. The cells of a release over a Voluntary
 * Self-identification question are cleared when one of its Persons withdraws consent.
 */
export const peopleProtectedRelease = tenantTable('people_protected_release', {
  purpose: enumColumn('purpose', PROTECTED_PURPOSES).notNull(),
  /** The canonical key of the series: scope, dimension, open dimension and flow. */
  series: text('series').notNull(),
  scopeKind: enumColumn('scope_kind', RELEASE_SCOPE_KINDS).notNull(),
  /** The Legal Entity of a `legal_entity` scope. */
  scopeId: idColumn('scope_id'),
  /** `self_identification.<question>` or `statutory_declaration.<field>`. */
  dimension: text('dimension').notNull(),
  /** The open dimension the protected one is crossed with, if any. */
  byDimension: text('by_dimension'),
  flow: enumColumn('flow', RELEASE_FLOWS),
  /** `2026-Q3` for a quarter end, `2025` for a year. */
  period: text('period').notNull(),
  /** The last day of the period. */
  referenceOn: localDateColumn('reference_on').notNull(),
  outcome: enumColumn('outcome', RELEASE_OUTCOMES).notNull(),
  /** Why it stands (`unchanged`, `small_change`) or is withheld (`parent_difference`). */
  reason: text('reason'),
  /** The release that stands for this period, when the outcome is `stands`. */
  standsOnId: idColumn('stands_on_id'),
  ...classified({
    /** The Persons the release counted, sorted; `null` when it stands on another. */
    members: jsonb('members').$type<readonly Id[]>(),
  }, 'employment'),
  memberCount: integer('member_count'),
  /** `sha256:<hex>` of the sorted member ids. */
  populationHash: text('population_hash'),
  ...classified({
    cells: jsonb('cells').$type<readonly StoredReleaseCell[]>(),
  }, 'protected'),
  minimum: integer('minimum').notNull(),
  /** The `disclosure` rule that decided the cells. */
  algorithm: text('algorithm').notNull(),
  releasedAt: instantColumn('released_at').notNull(),
  /** When the cells were cleared because a counted Person withdrew consent. */
  erasedAt: instantColumn('erased_at'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('people_protected_release_period_unique').on(table.organizationId, table.purpose, table.series, table.period),
  index('people_protected_release_series_idx').on(table.organizationId, table.purpose, table.series, table.referenceOn),
]);
export const peoplePayEquityRelease = tenantTable('people_pay_equity_release', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  fingerprint: text('fingerprint').notNull(),
  members: classified(jsonb('members').$type<readonly Id[]>().notNull(), 'employment'),
  cells: classified(jsonb('cells').$type<readonly import('./domain/pay-equity').EquityCell[]>().notNull(), 'protected'),
});
