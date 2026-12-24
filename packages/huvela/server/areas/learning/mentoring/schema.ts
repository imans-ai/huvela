/**
 * Tables of operation group `mentoring` of the `learning` area, in the `huvela` schema (ADR 0013),
 * prefixed `learning_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { LocalDate } from '../../../kernel/time';

export const mentoringRoles = ['mentor', 'mentee'] as const;
export const mentoringStates = ['proposed', 'active', 'closed', 'cancelled'] as const;

export const learningMentoringProgramme = tenantTable('learning_mentoring_programme', {
  ownerPersonId: classified(idColumn('owner_person_id').notNull(), 'development'),
  audienceVersionId: idColumn('audience_version_id'),
  name: text('name').notNull(),
  purpose: text('purpose').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on').notNull(),
  topics: jsonb('topics').$type<string[]>().notNull(),
  version: integer('version').notNull().default(1),
});

export const learningMentoringSignup = tenantTable('learning_mentoring_signup', {
  programmeId: idColumn('programme_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  role: enumColumn('role', mentoringRoles).notNull(),
  topics: classified(jsonb('topics').$type<string[]>().notNull(), 'development'),
}, (t, { reference }) => [reference(t.programmeId, learningMentoringProgramme, { onDelete: 'cascade' }), unique('learning_mentoring_signup_person_role_unique').on(t.organizationId, t.programmeId, t.personId, t.role)]);

export const learningMentoringRelationship = tenantTable('learning_mentoring_relationship', {
  programmeId: idColumn('programme_id'),
  mentor: classified(idColumn('mentor').notNull(), 'development'),
  mentee: classified(idColumn('mentee').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  goals: classified(jsonb('goals').$type<string[]>().notNull(), 'development'),
  lineManager: boolean('line_manager').notNull(),
  mentorAcceptedOn: localDateColumn('mentor_accepted_on'),
  menteeAcceptedOn: localDateColumn('mentee_accepted_on'),
  startsOn: localDateColumn('starts_on'),
  endsOn: localDateColumn('ends_on'),
  datesMet: classified(jsonb('dates_met').$type<LocalDate[]>().notNull(), 'development'),
  seriesId: classified(idColumn('series_id'), 'development'),
  state: enumColumn('state', mentoringStates).notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.programmeId, learningMentoringProgramme), unique('learning_mentoring_relationship_programme_pair_unique').on(t.organizationId, t.programmeId, t.mentor, t.mentee)]);
