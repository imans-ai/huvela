/**
 * Tables of operation group `offer` of the `services` area, in the `huvela` schema (ADR 0013),
 * prefixed `services_`. Re-exported by the area's `schema.ts`.
 *
 * - `services_linked_service_override`: HR's overlay on one Linked Service (ADR 0090), keyed by the
 *   Service's code key: hidden, labels per data locale, another category, an order, featured, and
 *   an Audience that only narrows the owner's. Never the route, the fulfilment or who may open it,
 *   which stay in the owner's code. Overwritten with audit, never deleted; a key whose owner
 *   stopped registering it is ignored.
 *
 * The Audience version is the `audience` kernel's row, stored as an opaque id. Nothing here is
 * about a person.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { servicesDesk } from '../desk/schema';
import { type LabelLocale, type ServiceLabels, SERVICE_CATEGORIES } from './domain/catalog';
import { SERVICE_DATA_CLASSES, type ServiceTerms } from './domain/desk-service';

export const BULLETIN_SURFACES = ['catalog', 'desk', 'service'] as const;
export const BULLETIN_KINDS = ['info', 'disruption'] as const;

export const servicesBulletin = tenantTable('services_bulletin', {
  surface: enumColumn('surface', BULLETIN_SURFACES).notNull(),
  /** Empty for the catalogue; otherwise a Desk or Service key. */
  key: text('key').notNull(),
  kind: enumColumn('kind', BULLETIN_KINDS).notNull(),
  from: localDateColumn('from').notNull(),
  until: localDateColumn('until').notNull(),
  texts: jsonb('texts').$type<ServiceLabels>().notNull(),
  audienceVersionId: idColumn('audience_version_id').notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('services_bulletin_surface_unique').on(table.organizationId, table.surface, table.key)]);

export const servicesLinkedServiceOverride = tenantTable('services_linked_service_override', {
  /** The Linked Service's key, as its owner registered it (`time-off.request`). */
  serviceKey: text('service_key').notNull(),
  hidden: boolean('hidden').notNull().default(false),
  /** The label per data locale (`pt-br`, `en`, `es`); a locale without one keeps the owner's. */
  labels: jsonb('labels').$type<ServiceLabels>().notNull().default({}),
  /** Another category; `null` keeps the owner's. */
  category: enumColumn('category', SERVICE_CATEGORIES),
  /** Position inside its category, lowest first; `null` keeps the registration order. */
  sortOrder: integer('sort_order'),
  featured: boolean('featured').notNull().default(false),
  /** An Audience version that narrows who sees the Service; `null` for everyone the owner allows. */
  audienceVersionId: idColumn('audience_version_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('services_linked_service_override_key_unique').on(table.organizationId, table.serviceKey),
]);

/** Where a Desk Service stands: being written, open in the catalogue, or retired (its requests stay). */
export const DESK_SERVICE_STATES = ['draft', 'published', 'retired'] as const;
export type DeskServiceState = (typeof DESK_SERVICE_STATES)[number];

/**
 * A Desk Service: Organization data, keyed `services.<code>`. Its live settings
 * are here, overwritten with audit: labels, summaries and keywords per data locale, the category,
 * the default Desk, order and featured, and a narrowing Audience. The terms of the next version
 * wait in `draft_terms` until published; `current_version_id` is the version a new request pins. A
 * Desk Service is never deleted; a default that cannot go (`retirable: false`, "Talk to HR") is
 * never retired.
 */
export const servicesDeskService = tenantTable('services_desk_service', {
  key: text('key').notNull(),
  state: enumColumn('state', DESK_SERVICE_STATES).notNull().default('draft'),
  retirable: boolean('retirable').notNull().default(true),
  labels: jsonb('labels').$type<ServiceLabels>().notNull().default({}),
  summaries: jsonb('summaries').$type<ServiceLabels>().notNull().default({}),
  keywords: jsonb('keywords').$type<Partial<Record<LabelLocale, readonly string[]>>>().notNull().default({}),
  category: enumColumn('category', SERVICE_CATEGORIES).notNull().default('other'),
  deskId: idColumn('desk_id'),
  sortOrder: integer('sort_order'),
  featured: boolean('featured').notNull().default(false),
  /** Shown after every other Service of its category ("Talk to HR" is always last). */
  last: boolean('last').notNull().default(false),
  audienceVersionId: idColumn('audience_version_id'),
  draftTerms: jsonb('draft_terms').$type<ServiceTerms | null>(),
  currentVersionId: idColumn('current_version_id'),
  currentVersionNumber: integer('current_version_number').notNull().default(0),
  retiredAt: instantColumn('retired_at'),
  retireReason: text('retire_reason'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.deskId, servicesDesk),
  unique('services_desk_service_key_unique').on(table.organizationId, table.key),
]);

/**
 * A Service Version (immutable): the terms a Service Request pins, with the questionnaire version
 * of its form and the standing identified Collection its answers go to (one per version, of the
 * version's Data Class, Q5). The Data Class and `restricted` are repeated as columns for the
 * requests that copy them. The questionnaire's rows are its own, kept as opaque ids.
 */
export const servicesServiceVersion = tenantTable('services_service_version', {
  serviceId: idColumn('service_id').notNull(),
  number: integer('number').notNull(),
  terms: jsonb('terms').$type<ServiceTerms>().notNull(),
  dataClass: enumColumn('data_class', SERVICE_DATA_CLASSES).notNull(),
  restricted: boolean('restricted').notNull(),
  questionnaireVersionId: idColumn('questionnaire_version_id').notNull(),
  collectionId: idColumn('collection_id').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: text('published_by'),
}, (table, { reference }) => [
  reference(table.serviceId, servicesDeskService),
  unique('services_service_version_number_unique').on(table.organizationId, table.serviceId, table.number),
]);
export const servicesSearchMiss = tenantTable('services_search_miss', {
  term: text('term').notNull(),
  on: localDateColumn('on').notNull(),
  count: integer('count').notNull(),
}, table => [unique('services_search_miss_day_term_unique').on(table.organizationId, table.on, table.term)]);
