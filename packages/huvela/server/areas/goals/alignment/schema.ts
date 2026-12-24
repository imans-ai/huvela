import { sql } from 'drizzle-orm';
import { boolean, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { goalsGoal, goalsKeyResult } from '../plans/schema';

export const linkKinds = ['contributes_to', 'depends_on'] as const;
export const goalsLink = tenantTable('goals_link', {
  sourceGoalId: idColumn('source_goal_id').notNull(),
  targetGoalId: idColumn('target_goal_id').notNull(),
  targetKeyResultId: idColumn('target_key_result_id'),
  kind: enumColumn('kind', linkKinds).notNull(),
  primary: boolean('primary').notNull().default(false),
  createdBy: classified(text('created_by').notNull(), 'directory'),
  removedAt: instantColumn('removed_at'),
  removedBy: classified(text('removed_by'), 'directory'),
  removeReason: text('remove_reason'),
}, (table, { reference }) => [
  reference(table.sourceGoalId, goalsGoal),
  reference(table.targetGoalId, goalsGoal),
  reference(table.targetKeyResultId, goalsKeyResult),
  uniqueIndex('goals_link_primary_unique').on(table.organizationId, table.sourceGoalId).where(sql`"primary" and "removed_at" is null`),
]);
