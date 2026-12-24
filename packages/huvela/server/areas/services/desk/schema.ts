/**
 * Tables of operation group `desk` of the `services` area, in the `huvela` schema (ADR 0013),
 * prefixed `services_`. Re-exported by the area's `schema.ts`.
 *
 * - `services_desk`: a Desk (ADR 0091): its key and name, the Access Profiles whose holders are its
 *   Desk Agents (by profile key), the member list that narrows them (`null`: every holder), its
 *   Desk Leads, and whether it is the Organization's fallback Desk. Overwritten with audit, never
 *   deleted.
 *
 * Persons are the people area's ids, kept with no foreign key; profiles are the access module's
 * keys. A profile key no longer known makes nobody an agent. A Desk is an Organization setting: who
 * answers which requests, as an approval route names its approvers, so it is not a record about
 * the persons it names.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { TemplateLocale } from './domain/reply-template';

export const CONTACT_METHODS = ['in_app', 'in_person', 'phone', 'via_supervisor'] as const;

export const servicesContactPreference = tenantTable('services_contact_preference', {
  personId: idColumn('person_id').notNull(),
  method: classified(enumColumn('method', CONTACT_METHODS).notNull(), 'employment'),
  note: classified(text('note'), 'employment'),
  version: integer('version').notNull().default(1),
}, table => [unique('services_contact_preference_person_unique').on(table.organizationId, table.personId)]);

export const servicesDesk = tenantTable('services_desk', {
  key: text('key').notNull(),
  name: text('name').notNull(),
  profileKeys: jsonb('profile_keys').$type<readonly string[]>().notNull().default([]),
  /** Named Persons who are its agents, among the profiles' holders; `null` for every holder. */
  memberPersonIds: jsonb('member_person_ids').$type<readonly Id[] | null>(),
  leadPersonIds: jsonb('lead_person_ids').$type<readonly Id[]>().notNull().default([]),
  fallback: boolean('fallback').notNull().default(false),
  version: integer('version').notNull().default(1),
}, table => [
  unique('services_desk_key_unique').on(table.organizationId, table.key),
]);

/**
 * `services_reply_template`: a Reply Template of one Desk: a ready text per data
 * locale, with the fields it may fill, that an agent inserts into a Reply. Its Desk's leads and
 * agents write it; overwritten with audit, retired rather than deleted. It holds no fact about a
 * person: the fields are filled when an agent inserts it.
 */
export const servicesReplyTemplate = tenantTable('services_reply_template', {
  deskId: idColumn('desk_id').notNull(),
  key: text('key').notNull(),
  /** A data locale (`pt-br`, `en`, `es`), checked by the module. */
  locale: text('locale').$type<TemplateLocale>().notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  retired: boolean('retired').notNull().default(false),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.deskId, servicesDesk),
  unique('services_reply_template_key_unique').on(table.organizationId, table.deskId, table.key, table.locale),
]);
export * from './report-schema';
