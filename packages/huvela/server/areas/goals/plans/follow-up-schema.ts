import { integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { goalsRitualDecision } from '../rituals/schema';
import { goalsGoal } from './schema';

export const initiativeStates = ['open', 'done', 'dropped'] as const;
export const goalsInitiative = tenantTable('goals_initiative', {
  goalId: idColumn('goal_id').notNull(),
  title: classified(text('title').notNull(), 'performance'),
  responsibleRelationshipId: classified(idColumn('responsible_relationship_id'), 'directory'),
  dueOn: localDateColumn('due_on'),
  doneOn: localDateColumn('done_on'),
  state: enumColumn('state', initiativeStates).notNull(),
  ritualDecisionId: idColumn('ritual_decision_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.goalId, goalsGoal), reference(table.ritualDecisionId, goalsRitualDecision)]);

export const goalsComment = tenantTable('goals_comment', {
  goalId: idColumn('goal_id').notNull(),
  authorRelationshipId: classified(idColumn('author_relationship_id').notNull(), 'directory'),
  text: classified(text('text'), 'performance'),
  retractedAt: instantColumn('retracted_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.goalId, goalsGoal)]);
