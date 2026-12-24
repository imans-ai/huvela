/**
 * Tables of the `access` kernel module, in the `huvela` schema (ADR 0008, ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `access_profile`: a named bundle of capability codes and Data Classes. The eight default
 *   profiles carry their `key` and copy key; a customer's profile carries its name. `version` is
 *   the number of its current version.
 * - `access_profile_version`: each version of a profile. Immutable: a Grant pins the version it was
 *   made with, so a later version never widens or narrows a Grant already given.
 * - `access_grant`: an Access Profile version given to a Host User over a population, from one
 *   instant to another, with a reason and a kind. Never changed except to end it (`ended_at`).
 * - `person_user_link`: the explicit, audited link between a Host User and a Person; at most one in
 *   force per user and per Person. Ending a link keeps the row.
 * - `access_seen_user`: the Host Users Huvela has seen sign in to the Organization, the only ones a
 *   Grant or a link can name (listing other users needs the Host).
 * - `access_clinical_open`: one row per read that returned `health_clinical` under the Grant of a
 *   holder without a clinical profile (a Designated Reviewer, ADR 0152), counted for the privacy
 *   officer. Immutable, like the access log it mirrors; it holds no value and names no Person.
 *
 * The Designated Reviewer constraints are a `constraints` column on the profile
 * version (every Grant of it) and on the Grant (what that Grant carries in the end). The Aggregate
 * Entitlements are a column of the profile version. A profile's description and
 * its retirement are columns of the profile. An area Grant's population kind,
 * issuing area and resource are columns of the Grant.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { type DataClass, classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';
import type { Id } from '../ids';
import type { GrantConstraints, ProfileConstraints } from './domain/constraints';

/** What names the members of an area's population kind: ids by name (`{ reviewId, plannerId }`). */
export type PopulationRef = Readonly<Record<string, string>>;

/** The kinds of Grant (ADR 0008): `break_glass` is the short self-service one. */
export const GRANT_KINDS = ['standard', 'temporary', 'break_glass'] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];

/** A column by its SQL name in a check constraint, unqualified, as Postgres reads it back. */
const column = (name: string) => sql`${sql.identifier(name)}`;

export const accessProfile = tenantTable('access_profile', {
  /** `administrator`, `employee`... for a default profile; the row's id for a customer's own. */
  key: text('key').notNull(),
  /** The copy key of a default profile's name; null for a customer's profile. */
  labelKey: text('label_key'),
  /** The name a customer gave; null for a default profile. */
  name: text('name'),
  /** The number of the current version. */
  version: integer('version').notNull().default(1),
  /** What a customer's profile is for, in their words; a default profile's comes from its copy. */
  description: text('description'),
  /** When the profile was retired: it gives no new Grant and takes no new version. */
  retiredAt: instantColumn('retired_at'),
  retiredBy: classified(text('retired_by'), 'directory'),
}, table => [
  unique('access_profile_key_unique').on(table.organizationId, table.key),
  check('access_profile_name_check', sql`(${column('label_key')} is null) <> (${column('name')} is null)`),
]);

export const accessProfileVersion = tenantTable('access_profile_version', {
  profileId: idColumn('profile_id').notNull(),
  /** 1, 2, 3… per profile. */
  number: integer('number').notNull(),
  /** Host Permission codes the profile lets its holders use over the Grant's population. */
  capabilities: jsonb('capabilities').$type<readonly string[]>().notNull(),
  dataClasses: jsonb('data_classes').$type<readonly DataClass[]>().notNull(),
  /**
   * Aggregate Entitlements (ADR 0161): capabilities a Grant of this version carries
   * only as aggregates over its population, never as rows; null: none.
   */
  aggregateEntitlements: jsonb('aggregate_entitlements').$type<readonly string[]>(),
  /** Why the version was made. */
  note: text('note'),
  /** The Designated Reviewer constraints every Grant of this version takes; null: none. */
  constraints: jsonb('constraints').$type<ProfileConstraints>(),
  /** The Host User who made it; null for a reference default. */
  createdBy: classified(text('created_by'), 'directory'),
}, (table, { reference }) => [
  reference(table.profileId, accessProfile),
  unique('access_profile_version_number_unique').on(table.organizationId, table.profileId, table.number),
]);

export const accessSeenUser = tenantTable('access_seen_user', {
  hostUserId: classified(text('host_user_id').notNull(), 'directory'),
  name: classified(text('name').notNull(), 'directory'),
  email: classified(text('email'), 'directory'),
  firstSeenAt: instantColumn('first_seen_at').notNull(),
  lastSeenAt: instantColumn('last_seen_at').notNull(),
}, table => [
  unique('access_seen_user_unique').on(table.organizationId, table.hostUserId),
]);

export const accessGrant = tenantTable('access_grant', {
  hostUserId: classified(text('host_user_id').notNull(), 'directory'),
  profileVersionId: idColumn('profile_version_id').notNull(),
  kind: enumColumn('kind', GRANT_KINDS).notNull(),
  /** The Legal Entities the population is limited to; null: every Legal Entity. */
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>(),
  /** The organisational units (with their descendants) it is limited to; null: every unit. */
  unitIds: jsonb('unit_ids').$type<readonly Id[]>(),
  /** Why a Grant spans more than one Legal Entity (ADR 0008: Grants are partitioned by Legal Entity). */
  justification: text('justification'),
  startsAt: instantColumn('starts_at').notNull(),
  /** The planned end (exclusive); null while open-ended. */
  endsAt: instantColumn('ends_at'),
  reason: text('reason').notNull(),
  grantedBy: classified(text('granted_by').notNull(), 'directory'),
  /** When it was ended early; the Grant gives nothing from this instant. */
  endedAt: instantColumn('ended_at'),
  endedBy: classified(text('ended_by'), 'directory'),
  endReason: text('end_reason'),
  /** The constraints the Grant carries, its profile version's and its own together; null: none. */
  constraints: jsonb('constraints').$type<GrantConstraints>(),
  version: integer('version').notNull().default(1),
  /**
   * An area Grant (ADR 0061): the population kind an area registered
   * (`compensation.review_assignment`) and its reference (the review and the planner), which
   * together are the Grant's population with its Legal Entities; null: a Grant over Legal Entities
   * and units only.
   */
  populationKind: text('population_kind'),
  populationRef: classified(jsonb('population_ref').$type<PopulationRef>(), 'directory'),
  /** The area whose command issued the Grant (the population kind's module); null: given in Settings. */
  issuedBy: text('issued_by'),
  /** The one record of the issuing area the Grant is bound to (a Compensation Review), ended with it. */
  resourceKind: text('resource_kind'),
  resourceId: idColumn('resource_id'),
}, (table, { reference }) => [
  reference(table.profileVersionId, accessProfileVersion),
  check('access_grant_period_check', sql`${column('ends_at')} is null or ${column('ends_at')} > ${column('starts_at')}`),
  check('access_grant_ended_check', sql`(${column('ended_at')} is null) = (${column('ended_by')} is null)`),
  check('access_grant_population_kind_check', sql`(${column('population_kind')} is null) = (${column('population_ref')} is null)`),
  check('access_grant_issued_check', sql`(${column('issued_by')} is null) = (${column('resource_kind')} is null) and (${column('resource_kind')} is null) = (${column('resource_id')} is null) and (${column('issued_by')} is null) = (${column('population_kind')} is null)`),
  index('access_grant_user_idx').on(table.organizationId, table.hostUserId),
  index('access_grant_resource_idx').on(table.organizationId, table.resourceKind, table.resourceId),
]);

export const personUserLink = tenantTable('person_user_link', {
  personId: classified(idColumn('person_id').notNull(), 'directory'),
  hostUserId: classified(text('host_user_id').notNull(), 'directory'),
  linkedBy: classified(text('linked_by').notNull(), 'directory'),
  linkedAt: instantColumn('linked_at').notNull(),
  reason: text('reason'),
  unlinkedAt: instantColumn('unlinked_at'),
  unlinkedBy: classified(text('unlinked_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('person_user_link_person_unique').on(table.organizationId, table.personId).where(sql`${column('unlinked_at')} is null`),
  uniqueIndex('person_user_link_user_unique').on(table.organizationId, table.hostUserId).where(sql`${column('unlinked_at')} is null`),
]);

/** How a clinical file was opened: shown, downloaded or exported. */
export const CLINICAL_OPEN_ACCESS = ['read', 'download', 'export'] as const;

export const accessClinicalOpen = tenantTable('access_clinical_open', {
  grantId: idColumn('grant_id').notNull(),
  hostUserId: classified(text('host_user_id').notNull(), 'directory'),
  occurredAt: instantColumn('occurred_at').notNull(),
  access: enumColumn('access', CLINICAL_OPEN_ACCESS).notNull(),
  /** The operation that returned the data. */
  entryPoint: text('entry_point').notNull(),
  /** How many records (files) the read returned under the Grant. */
  subjectCount: integer('subject_count').notNull(),
}, (table, { reference }) => [
  reference(table.grantId, accessGrant),
  index('access_clinical_open_occurred_idx').on(table.organizationId, table.occurredAt),
]);
