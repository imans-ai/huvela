import { integer, jsonb, unique } from 'drizzle-orm/pg-core';
import { tenantTable } from '../../db/schema/columns';
import type { PerformanceDefaults } from './settings-store';

export const performanceSetting = tenantTable('performance_setting', {
  defaults: jsonb('defaults').$type<PerformanceDefaults>().notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('performance_setting_organization_unique').on(table.organizationId)]);
