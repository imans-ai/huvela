/**
 * Tables of the `notifications` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `notification`: one row per recipient of an emitted Notification. The recipient is a Person
 *   (the row follows whoever is linked to that Person when it is read) or a Host User. The subject
 *   is the record it is about, with its anchors, so access is re-checked in plain SQL when the row
 *   is read. `params` hold only values of no sensitive Data Class, as the type declares them.
 * - `notification_delivery`: the state of each external channel of a row (e-mail), delivered
 *   through the outbox after the commit: pending, delivered, not available (no adapter), refused on
 *   a demo Organization, or failed.
 * - `notification_setting`: the Organization's setting for one type (on or off, its channels).
 * - `notification_preference`: one Host User's muted channels for one optional type.
 * - `notification_batch_event`: the emitter keys a batched row has counted, so an emitter that runs
 *   twice counts once.
 * - `notification_contact_policy`: whether the Organization relaxed the Contact Window, where its
 *   Country Pack lets it.
 * - `notification_establishment_window`: an Establishment's working window, in its zone, or its
 *   declaration that it works in shifts and has no single window. The Establishment is the
 *   structure module's and is checked through its entry point, so there is no foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, subjectColumns, tenantTable } from '../../db/schema/columns';
import { type Channel, EXTERNAL_CHANNELS } from './domain/channels';
import type { WeeklyWindow } from './domain/contact-window';

/** The states of an external delivery. */
export const DELIVERY_STATES = ['pending', 'delivered', 'not_available', 'refused_demo'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

/**
 * What the Contact Window said for a row's external channels when it was emitted: `open` (inside
 * the window, or the person has no working time), `held` (until `contact_from`), `withheld` (no
 * opening known: an Establishment without a single window), `urgent` (an urgent type broke it),
 * `relaxed` (the Organization relaxed it where the pack allows). Recorded and shown; the holding
 * itself waits for the first external channel (ADR 0145).
 */
export const CONTACT_DECISIONS = ['open', 'held', 'withheld', 'urgent', 'relaxed'] as const;
export type ContactDecision = (typeof CONTACT_DECISIONS)[number];

/** A parameter value as stored: a short text or a number. */
export type ParamValue = string | number;

const column = (name: string) => sql`${sql.identifier(name)}`;

export const notification = tenantTable('notification', {
  /** The type's key (`notifications.break_glass_review`), declared in code. */
  type: text('type').notNull(),
  /** `person:<id>` or `user:<id>`: who it is for, as the duplicate check reads it. */
  recipientKey: text('recipient_key').notNull(),
  /** The Person it is for; whoever is linked to the Person when it is read sees it. */
  recipientPersonId: classified(idColumn('recipient_person_id'), 'directory'),
  /** The Host User it is for, when it is for a user rather than a Person. */
  recipientUserId: classified(text('recipient_user_id'), 'directory'),
  ...subjectColumns(),
  /** The type's parameters: references and values of no sensitive Data Class. */
  params: classified(jsonb('params').$type<Readonly<Record<string, ParamValue>>>().notNull(), 'directory'),
  /** Whether the list and the bell show it (an optional type whose app channel is muted still records e-mail). */
  inApp: boolean('in_app').notNull(),
  /** The emitter's key for this occurrence, so an emitter that runs twice notifies once. */
  dedupeKey: text('dedupe_key'),
  occurredAt: instantColumn('occurred_at').notNull(),
  readAt: instantColumn('read_at'),
  /** A batched type's key ("comments on this Publication"): the unread row of a key counts the events. */
  batchKey: text('batch_key'),
  /** How many events the row stands for; 1 unless batched. */
  batchCount: integer('batch_count').notNull().default(1),
  /** The Contact Window's decision for the external channels; `null` with none. */
  contact: enumColumn('contact', CONTACT_DECISIONS),
  /** When `held`: the moment the window opens. */
  contactFrom: instantColumn('contact_from'),
}, table => [
  check('notification_recipient_check', sql`(${column('recipient_person_id')} is null) <> (${column('recipient_user_id')} is null)`),
  uniqueIndex('notification_dedupe_unique').on(table.organizationId, table.type, table.dedupeKey, table.recipientKey).where(sql`${column('dedupe_key')} is not null`),
  uniqueIndex('notification_batch_unique').on(table.organizationId, table.type, table.recipientKey, table.batchKey).where(sql`${column('batch_key')} is not null and ${column('read_at')} is null`),
  index('notification_person_idx').on(table.organizationId, table.recipientPersonId, table.occurredAt),
  index('notification_user_idx').on(table.organizationId, table.recipientUserId, table.occurredAt),
]);

export const notificationDelivery = tenantTable('notification_delivery', {
  notificationId: idColumn('notification_id').notNull(),
  channel: enumColumn('channel', EXTERNAL_CHANNELS).notNull(),
  state: enumColumn('state', DELIVERY_STATES).notNull(),
  settledAt: instantColumn('settled_at'),
}, (table, { reference }) => [
  reference(table.notificationId, notification, { onDelete: 'cascade' }),
  unique('notification_delivery_channel_unique').on(table.organizationId, table.notificationId, table.channel),
]);

export const notificationSetting = tenantTable('notification_setting', {
  type: text('type').notNull(),
  enabled: boolean('enabled').notNull(),
  channels: jsonb('channels').$type<readonly Channel[]>().notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('notification_setting_type_unique').on(table.organizationId, table.type),
]);

export const notificationPreference = tenantTable('notification_preference', {
  hostUserId: classified(text('host_user_id').notNull(), 'directory'),
  type: text('type').notNull(),
  muted: jsonb('muted').$type<readonly Channel[]>().notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
}, table => [
  unique('notification_preference_unique').on(table.organizationId, table.hostUserId, table.type),
]);

export const notificationBatchEvent = tenantTable('notification_batch_event', {
  type: text('type').notNull(),
  recipientKey: text('recipient_key').notNull(),
  /** The emitter's key of one counted event. */
  eventKey: text('event_key').notNull(),
}, table => [
  unique('notification_batch_event_unique').on(table.organizationId, table.type, table.recipientKey, table.eventKey),
]);

export const notificationContactPolicy = tenantTable('notification_contact_policy', {
  relaxed: boolean('relaxed').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('notification_contact_policy_unique').on(table.organizationId),
]);

export const notificationEstablishmentWindow = tenantTable('notification_establishment_window', {
  establishmentId: idColumn('establishment_id').notNull(),
  /** The Establishment works in shifts: no single window; non-urgent external delivery waits for schedules. */
  noSingleWindow: boolean('no_single_window').notNull(),
  /** The weekly window in the Establishment's zone; `null` exactly when there is no single window. */
  window: jsonb('window').$type<WeeklyWindow>(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: instantColumn('updated_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('notification_establishment_window_unique').on(table.organizationId, table.establishmentId),
  check('notification_establishment_window_check', sql`${column('no_single_window')} = (${column('window')} is null)`),
]);
