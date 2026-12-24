/**
 * Tables of the `seeding` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `seeding_demo_marker`: one row for an Organization the demo story was loaded into, with the
 *   anchor date its dates are relative to. Its presence is what "is this a demo Organization?"
 *   answers, and what blocks every external transmission.
 * - `seeding_defaults_ledger`: which version of which module's reference default was inserted
 *   into the Organization, so each version is inserted once and never again.
 */
import { integer, text, unique } from 'drizzle-orm/pg-core';
import { localDateColumn, tenantTable } from '../../db/schema/columns';

export const seedingDemoMarker = tenantTable('seeding_demo_marker', {
  /** The day the story's dates are relative to, captured once when the story was loaded. */
  anchorDate: localDateColumn('anchor_date').notNull(),
  /** The demo group's display name, for screens that greet a demo Organization (Home). */
  groupName: text('group_name').notNull(),
  /** The version of the story that was loaded. */
  storyVersion: integer('story_version').notNull(),
}, table => [unique('seeding_demo_marker_organization_unique').on(table.organizationId)]);

export const seedingDefaultsLedger = tenantTable('seeding_defaults_ledger', {
  /** The module that declared the default. */
  module: text('module').notNull(),
  /** The default's key, stable within the module. */
  key: text('key').notNull(),
  version: integer('version').notNull(),
}, table => [unique('seeding_defaults_ledger_entry_unique').on(table.organizationId, table.module, table.key, table.version)]);
