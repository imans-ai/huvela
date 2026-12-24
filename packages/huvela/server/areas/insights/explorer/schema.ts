/**
 * Tables of operation group `explorer` of the `insights` area, in the `huvela` schema (ADR 0013),
 * prefixed `insights_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { ExplorerQuery } from './explore';

export const insightsView = tenantTable('insights_view', {
  owner: classified(text('owner').notNull(), 'directory'),
  title: classified(text('title').notNull(), 'directory'),
  query: jsonb('query').$type<ExplorerQuery>().notNull(),
  definitions: jsonb('definitions').$type<Readonly<Record<string, number>>>().notNull(),
  version: integer('version').notNull(),
  deletedAt: instantColumn('deleted_at'),
});

export const insightsViewShare = tenantTable('insights_view_share', {
  viewId: idColumn('view_id').notNull(),
  kind: enumColumn('kind', ['person', 'profile']).notNull(),
  target: classified(text('target').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.viewId, insightsView, { onDelete: 'cascade' }),
  unique('insights_view_share_target_unique').on(table.organizationId, table.viewId, table.kind, table.target),
]);

export const insightsPinboard = tenantTable('insights_pinboard', {
  owner: classified(text('owner').notNull(), 'directory'),
  title: classified(text('title').notNull(), 'directory'),
  version: integer('version').notNull(),
});

export const insightsPinboardItem = tenantTable('insights_pinboard_item', {
  pinboardId: idColumn('pinboard_id').notNull(),
  viewId: idColumn('view_id').notNull(),
  position: integer('position').notNull(),
}, (table, { reference }) => [
  reference(table.pinboardId, insightsPinboard, { onDelete: 'cascade' }),
  reference(table.viewId, insightsView, { onDelete: 'cascade' }),
  unique('insights_pinboard_item_position_unique').on(table.organizationId, table.pinboardId, table.position),
  unique('insights_pinboard_item_view_unique').on(table.organizationId, table.pinboardId, table.viewId),
]);
