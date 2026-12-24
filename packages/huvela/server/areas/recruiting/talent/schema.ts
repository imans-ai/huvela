/**
 * Tables of operation group `talent` of the `recruiting` area, in the `huvela` schema (ADR 0013),
 * prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_talent_profile`: the reusable recruiting record of a Person, one per Person:
 *   headline, summary, experience, education, languages with level, links, preferences, tags from
 *   the Catalog `recruiting.tag` and the current CV Document. The entries are stored as JSON lists
 *   of text (no field for a protected characteristic, ADR 0073). Every value is `recruitment`; the
 *   Person is referenced by id.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { ProfileEducation, ProfileExperience, ProfileLanguage, ProfileLink, ProfilePreferences } from './domain/profile';

export const recruitingTalentProfile = tenantTable('recruiting_talent_profile', {
  personId: classified(idColumn('person_id').notNull(), 'recruitment'),
  ...classified({
    headline: text('headline'),
    summary: text('summary'),
    experience: jsonb('experience').$type<readonly ProfileExperience[]>().notNull().default([]),
    education: jsonb('education').$type<readonly ProfileEducation[]>().notNull().default([]),
    languages: jsonb('languages').$type<readonly ProfileLanguage[]>().notNull().default([]),
    links: jsonb('links').$type<readonly ProfileLink[]>().notNull().default([]),
    preferences: jsonb('preferences').$type<ProfilePreferences>().notNull().default({}),
    tags: jsonb('tags').$type<readonly string[]>().notNull().default([]),
    /** The current CV: a Document of the `documents` kernel attached to this profile. */
    cvDocumentId: idColumn('cv_document_id'),
  }, 'recruitment'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recruiting_talent_profile_person_unique').on(table.organizationId, table.personId),
]);

export const poolStates = ['invited', 'active', 'expired', 'withdrawn'] as const;
export const prospectOrigins = ['sourced', 'referred'] as const;

export const recruitingPoolMembership = tenantTable('recruiting_pool_membership', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    personId: idColumn('person_id').notNull(),
    state: enumColumn('state', poolStates).notNull(),
    consentId: idColumn('consent_id'),
    consentVersion: integer('consent_version'),
    textVersionId: idColumn('text_version_id'),
    evidenceDocumentId: idColumn('evidence_document_id'),
    expiresOn: localDateColumn('expires_on'),
    reviewOn: localDateColumn('review_on'),
  }, 'recruitment'),
  contactDigests: classified(text('contact_digests').array().notNull().default(sql`'{}'::text[]`), 'personal_identity'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('recruiting_pool_current_unique').on(table.organizationId, table.legalEntityId, table.personId)
    .where(sql`${table.state} in ('invited', 'active')`),
  unique('recruiting_pool_consent_unique').on(table.organizationId, table.consentId),
  index('recruiting_pool_person_idx').on(table.organizationId, table.personId),
]);

export const recruitingProspect = tenantTable('recruiting_prospect', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    name: text('name'),
    email: text('email'),
    phone: text('phone'),
    contactDigests: text('contact_digests').array().notNull(),
  }, 'personal_identity'),
  ...classified({
    origin: enumColumn('origin', prospectOrigins).notNull(),
    noticeDueOn: localDateColumn('notice_due_on').notNull(),
    noticeSentOn: localDateColumn('notice_sent_on'),
    noticeVersionId: idColumn('notice_version_id'),
    silenceDueOn: localDateColumn('silence_due_on'),
  }, 'recruitment'),
  version: integer('version').notNull().default(1),
}, table => [
  check('recruiting_prospect_contact_check', sql`${table.email} is not null or ${table.phone} is not null`),
  index('recruiting_prospect_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const recruitingContactSuppression = tenantTable('recruiting_contact_suppression', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  digest: classified(text('digest').notNull(), 'personal_identity'),
  reason: classified(enumColumn('reason', ['objection', 'erasure'] as const).notNull(), 'recruitment'),
  reviewOn: classified(localDateColumn('review_on').notNull(), 'recruitment'),
}, table => [unique('recruiting_contact_suppression_digest_unique').on(table.organizationId, table.digest)]);
