/**
 * Tables of the Blackout Period part of operation group `programming`, in the `huvela` schema,
 * prefixed `time_off_`. Re-exported by the group's `schema.ts`.
 *
 * `time_off_blackout_period`: dates in which worker requests are warned (`warn`) or refused
 * (`block`), for a scope (a Legal Entity, an Establishment, or a unit with the units below it),
 * limited to some categories or types (none: every type), with named exceptions (relationships it
 * never applies to). Organization settings: the exceptions are ids, read back through the people
 * area for a viewer who may see them.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';

export const BLACKOUT_SCOPES = ['legal_entity', 'establishment', 'unit'] as const;
export type BlackoutScope = (typeof BLACKOUT_SCOPES)[number];

export const BLACKOUT_EFFECTS = ['warn', 'block'] as const;
export type BlackoutEffect = (typeof BLACKOUT_EFFECTS)[number];

const column = (name: string) => sql.identifier(name);

export const timeOffBlackoutPeriod = tenantTable('time_off_blackout_period', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  scopeKind: enumColumn('scope_kind', BLACKOUT_SCOPES).notNull(),
  /** The Legal Entity, Establishment or unit the scope names. */
  scopeId: idColumn('scope_id').notNull(),
  /** The name the Organization gave it ("Fechamento comercial do trimestre"). */
  name: text('name').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  /** Last day, inclusive. */
  endsOn: localDateColumn('ends_on').notNull(),
  effect: enumColumn('effect', BLACKOUT_EFFECTS).notNull(),
  /** Core categories it applies to; with no type either, every type. */
  categories: jsonb('categories').$type<readonly string[]>().notNull().default([]),
  typeCodes: jsonb('type_codes').$type<readonly string[]>().notNull().default([]),
  /** Relationships it never applies to. */
  exceptions: jsonb('exceptions').$type<readonly Id[]>().notNull().default([]),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  check('time_off_blackout_period_dates_check', sql`${column('ends_on')} >= ${column('starts_on')}`),
  index('time_off_blackout_period_entity_idx').on(table.organizationId, table.legalEntityId, table.startsOn),
]);

export type BlackoutRow = typeof timeOffBlackoutPeriod.$inferSelect;
