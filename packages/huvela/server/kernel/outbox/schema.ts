/**
 * Tables of the `outbox` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only the outbox reads or writes them.
 *
 * - `outbox_event`: one row per published event, in a versioned envelope. `data` holds references
 *   (ids and codes), never personal values. Ids are UUID v7, so ordering by id is publication order.
 * - `outbox_delivery`: one row per event and subscriber, written in the publisher's transaction:
 *   the subscriber's progress (pending, delivered, or failed after the last attempt), the
 *   attempts so far, when the next one is due and the last error.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';

export const DELIVERY_STATES = ['pending', 'delivered', 'failed'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

export const outboxEvent = tenantTable('outbox_event', {
  /** `<module>.<entity>.<past-tense>.v<n>`. */
  type: text('type').notNull(),
  legalEntityId: idColumn('legal_entity_id'),
  occurredAt: instantColumn('occurred_at').notNull(),
  subjectKind: text('subject_kind').notNull(),
  subjectId: idColumn('subject_id').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  /** The request that published it, to follow a reaction back to its cause in the logs. */
  correlationId: text('correlation_id').notNull(),
}, table => [index('outbox_event_subject_idx').on(table.organizationId, table.subjectKind, table.subjectId)]);

export const outboxDelivery = tenantTable('outbox_delivery', {
  eventId: idColumn('event_id').notNull(),
  /** The subscriber's registered name (`<module>.<name>`). */
  subscriber: text('subscriber').notNull(),
  status: enumColumn('status', DELIVERY_STATES).notNull(),
  attempts: integer('attempts').notNull(),
  /** When the next attempt is due; null for a delivery never attempted, which is due at once. */
  nextAttemptAt: instantColumn('next_attempt_at'),
  lastError: text('last_error'),
  /** When it was delivered, or when the outbox gave up. */
  settledAt: instantColumn('settled_at'),
}, (table, { reference }) => [
  reference(table.eventId, outboxEvent),
  unique('outbox_delivery_event_subscriber_unique').on(table.organizationId, table.eventId, table.subscriber),
  index('outbox_delivery_status_idx').on(table.organizationId, table.status, table.nextAttemptAt),
]);
