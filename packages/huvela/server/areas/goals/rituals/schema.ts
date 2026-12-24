/**
 * Tables of operation group `rituals` of the `goals` area, in the `huvela` schema (ADR 0013),
 * prefixed `goals_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { goalsCycle } from '../cycles/schema';
import { goalsGoal } from '../plans/schema';
import type { AgendaReason } from './domain/agenda';

export const ritualKinds = ['planning', 'follow_up', 'review', 'retrospective'] as const;
export const goalsRitual = tenantTable('goals_ritual', {
  kind: enumColumn('kind', ritualKinds).notNull(),
  cycleId: idColumn('cycle_id').notNull(),
  unitId: idColumn('unit_id'),
  heldOn: localDateColumn('held_on').notNull(),
  facilitatorRelationshipId: classified(idColumn('facilitator_relationship_id').notNull(), 'directory'),
  notes: classified(text('notes'), 'directory'),
}, (table, { reference }) => [reference(table.cycleId, goalsCycle)]);

export const goalsRitualParticipant = tenantTable('goals_ritual_participant', {
  ritualId: idColumn('ritual_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'directory'),
}, (table, { reference }) => [reference(table.ritualId, goalsRitual), unique('goals_ritual_participant_unique').on(table.organizationId, table.ritualId, table.relationshipId)]);

export const goalsRitualAgendaEntry = tenantTable('goals_ritual_agenda_entry', {
  ritualId: idColumn('ritual_id').notNull(),
  goalId: idColumn('goal_id').notNull(),
  reasons: classified(jsonb('reasons').$type<AgendaReason[]>().notNull(), 'performance'),
  dependencyGoalIds: jsonb('dependency_goal_ids').$type<Id[]>().notNull(),
}, (table, { reference }) => [reference(table.ritualId, goalsRitual), reference(table.goalId, goalsGoal)]);

export const goalsRitualDecision = tenantTable('goals_ritual_decision', {
  ritualId: idColumn('ritual_id').notNull(),
  goalId: idColumn('goal_id'),
  position: integer('position').notNull(),
  text: classified(text('text').notNull(), 'performance'),
}, (table, { reference }) => [reference(table.ritualId, goalsRitual), reference(table.goalId, goalsGoal)]);

export { goalsComment, goalsInitiative } from '../plans/follow-up-schema';
