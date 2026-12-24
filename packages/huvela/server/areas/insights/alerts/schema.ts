/**
 * Tables of operation group `alerts` of the `insights` area, in the `huvela` schema (ADR 0013),
 * prefixed `insights_`. Re-exported by the area's `schema.ts`.
 */
import { text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { insightsSchedule } from '../deliveries/schema';

export const insightsAlertFiring = tenantTable('insights_alert_firing', {
  ruleId: idColumn('rule_id').notNull(),
  recipientUserId: classified(text('recipient_user_id').notNull(), 'directory'),
  periodEnd: localDateColumn('period_end').notNull(),
  resultId: idColumn('result_id').notNull(),
}, (table, { reference }) => [
  reference(table.ruleId, insightsSchedule),
  unique('insights_alert_firing_recipient_period_unique').on(table.organizationId, table.ruleId, table.recipientUserId, table.periodEnd),
]);
