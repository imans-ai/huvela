/**
 * Tables of the Ethics channel's intake, in the `huvela` schema. Re-exported by
 * the area's `schema.ts`. Only this area reads or writes them.
 *
 * - `governance_ethics_channel`: the Organization's one channel: where a person reports, and
 *   whether it is receiving Ethics Referrals.
 * - `governance_ethics_referral`: a matter another area referred, with the area, an optional
 *   reference to its record (an opaque id, no foreign key: the record is the other area's) and the
 *   text. It has no reporter column and stores neither address nor user agent.
 * - `governance_ethics_reporter`: the reporter of a referral, only when they consented, in a table
 *   of its own (identity kept apart, revealed only through the channel's reveal procedure).
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { ETHICS_SOURCES, REFERRAL_STATES } from './domain/ethics';

/** A column by its SQL name in a check constraint, unqualified, as Postgres reads it back. */
const column = (name: string) => sql`${sql.identifier(name)}`;

export const governanceEthicsChannel = tenantTable('governance_ethics_channel', {
  /** Where a person reports: a link, an e-mail or a phone number, as the Organization writes it. */
  address: text('address').notNull(),
  /** Whether the channel takes Ethics Referrals from the areas now. */
  receiving: boolean('receiving').notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  updatedBy: classified(text('updated_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('governance_ethics_channel_organization_unique').on(table.organizationId),
]);

export const governanceEthicsReferral = tenantTable('governance_ethics_referral', {
  /** The handlers' reference (`ETH-2026/0001`); never given to the referring area. */
  protocol: text('protocol').notNull(),
  sourceArea: enumColumn('source_area', ETHICS_SOURCES).notNull(),
  /** The referring area's record, when there is one: its subject kind and id. */
  sourceKind: text('source_kind'),
  sourceId: idColumn('source_id'),
  /** What the reporter wrote or agreed to pass on; it may identify them. */
  text: classified(text('text'), 'whistleblowing_identity'),
  /** Whether the reporter consented to their identity reaching the channel (it is kept in `governance_ethics_reporter`). */
  reporterShared: boolean('reporter_shared').notNull(),
  receivedAt: instantColumn('received_at').notNull(),
  state: enumColumn('state', REFERRAL_STATES).notNull(),
  takenUpAt: instantColumn('taken_up_at'),
  takenUpBy: classified(text('taken_up_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('governance_ethics_referral_protocol_unique').on(table.organizationId, table.protocol),
  index('governance_ethics_referral_state_idx').on(table.organizationId, table.state, table.receivedAt),
  check('governance_ethics_referral_content_check', sql`${column('source_id')} is not null or ${column('text')} is not null`),
  check('governance_ethics_referral_source_check', sql`(${column('source_kind')} is null) = (${column('source_id')} is null)`),
  check('governance_ethics_referral_taken_up_check', sql`(${column('state')} = 'taken_up') = (${column('taken_up_at')} is not null)`),
]);

export const governanceEthicsReporter = tenantTable('governance_ethics_reporter', {
  referralId: idColumn('referral_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'whistleblowing_identity'),
}, (table, { reference }) => [
  unique('governance_ethics_reporter_referral_unique').on(table.organizationId, table.referralId),
  index('governance_ethics_reporter_person_idx').on(table.organizationId, table.personId),
  reference(table.referralId, governanceEthicsReferral),
]);
