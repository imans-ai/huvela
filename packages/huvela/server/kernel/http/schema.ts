/**
 * Tables of the `http` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`.
 *
 * `idempotency_key` remembers the first outcome of a command called with an idempotency key, so
 * a retried request returns it without running the command again. Only the command runner reads
 * or writes it.
 */
import { jsonb, text, unique } from 'drizzle-orm/pg-core';
import { tenantTable } from '../../db/schema/columns';

export const idempotencyKey = tenantTable('idempotency_key', {
  /** The command's name (`<module>.<command>`): a key is unique per command. */
  operation: text('operation').notNull(),
  key: text('key').notNull(),
  /** Hash of the command's input, to refuse the same key sent with different information. */
  requestHash: text('request_hash').notNull(),
  /** `{ value }`: the JSON form of the first result. */
  result: jsonb('result').$type<{ value?: unknown }>().notNull(),
}, table => [unique('idempotency_key_operation_key_unique').on(table.organizationId, table.operation, table.key)]);
