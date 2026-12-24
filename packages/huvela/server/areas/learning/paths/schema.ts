import { integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, tenantTable } from '../../../db/schema/columns';
import type { PathDefinition } from './model';

export const learningPath = tenantTable('learning_path', {
  code: text('code').notNull(),
  draft: jsonb('draft').$type<PathDefinition>(),
  version: integer('version').notNull().default(1),
}, t => [uniqueIndex('learning_path_code_unique').on(t.organizationId, t.code)]);

export const learningPathVersion = tenantTable('learning_path_version', {
  pathId: idColumn('path_id').notNull(),
  number: integer('number').notNull(),
  definition: jsonb('definition').$type<PathDefinition>().notNull(),
}, (t, { reference }) => [reference(t.pathId, learningPath), uniqueIndex('learning_path_version_number_unique').on(t.organizationId, t.pathId, t.number)]);

export const learningPathEnrolment = tenantTable('learning_path_enrolment', {
  assignmentId: classified(idColumn('assignment_id').notNull(), 'development'),
  pathVersionId: classified(idColumn('path_version_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
}, (t, { reference }) => [reference(t.pathVersionId, learningPathVersion),
  uniqueIndex('learning_path_enrolment_assignment_unique').on(t.organizationId, t.assignmentId)]);
