/**
 * Tables of operation group `cycles` of the `goals` area, in the `huvela` schema (ADR 0013),
 * prefixed `goals_`. Re-exported by the area's `schema.ts`.
 *
 * - `goals_cycle`: a Goal Cycle: code unique per Organization, name, dates, an optional parent
 *   cycle (containment in time only), a scope (the Organization, a unit with its descendants, or a
 *   Legal Entity), a time zone, the plan lock and closing dates, the settings and its state. A
 *   business record: no personal data.
 *
 * Units and Legal Entities belong to other modules: their ids carry no foreign key and are checked
 * through those modules' entry points; the parent cycle is checked by the command.
 */
import { sql } from 'drizzle-orm';
import { check, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable, timeZoneColumn } from '../../../db/schema/columns';
import { CYCLE_SCOPES, CYCLE_STATES, type CycleSettings } from './domain/cycle';

export const goalsCycle = tenantTable('goals_cycle', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on').notNull(),
  parentCycleId: idColumn('parent_cycle_id'),
  scopeKind: enumColumn('scope_kind', CYCLE_SCOPES).notNull(),
  scopeUnitId: idColumn('scope_unit_id'),
  scopeLegalEntityId: idColumn('scope_legal_entity_id'),
  timeZone: timeZoneColumn('time_zone').notNull(),
  planLockOn: localDateColumn('plan_lock_on').notNull(),
  closingOpensOn: localDateColumn('closing_opens_on').notNull(),
  settings: jsonb('settings').$type<CycleSettings>().notNull(),
  state: enumColumn('state', CYCLE_STATES).notNull().default('open'),
  closedAt: instantColumn('closed_at'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('goals_cycle_code_unique').on(table.organizationId, table.code),
  check('goals_cycle_dates_check', sql`${table.startsOn} < ${table.endsOn} and ${table.planLockOn} between ${table.startsOn} and ${table.endsOn} and ${table.closingOpensOn} between ${table.planLockOn} and ${table.endsOn}`),
  check('goals_cycle_scope_check', sql`(${table.scopeKind} = 'organization' and ${table.scopeUnitId} is null and ${table.scopeLegalEntityId} is null) or (${table.scopeKind} = 'org_unit' and ${table.scopeUnitId} is not null and ${table.scopeLegalEntityId} is null) or (${table.scopeKind} = 'legal_entity' and ${table.scopeLegalEntityId} is not null and ${table.scopeUnitId} is null)`),
]);

export const goalsSetting = tenantTable('goals_setting', {
  cycleDefaults: jsonb('cycle_defaults').$type<CycleSettings>().notNull(),
  minimumGroupSize: integer('minimum_group_size').notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('goals_setting_organization_unique').on(table.organizationId),
  check('goals_setting_minimum_group_size_check', sql`${table.minimumGroupSize} >= 5`)]);
