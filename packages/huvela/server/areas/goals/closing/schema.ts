import { boolean, integer, jsonb, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, tenantTable } from '../../../db/schema/columns';
import { goalsGoal } from '../plans/schema';
import type { ResultEvidence } from './evidence';

/** An append-only version. Sealing and reopening both leave the previous evidence intact. */
export const goalsResult = tenantTable('goals_result', {
  goalId: idColumn('goal_id').notNull(),
  number: integer('number').notNull(),
  sealed: boolean('sealed').notNull(),
  evidence: classified(jsonb('evidence').$type<ResultEvidence>().notNull(), 'performance'),
}, (table, { reference }) => [
  reference(table.goalId, goalsGoal),
  unique('goals_result_number_unique').on(table.organizationId, table.goalId, table.number),
]);
