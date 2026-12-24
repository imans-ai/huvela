/**
 * Tables of operation group `profile` of the `career` area, in the `huvela` schema (ADR 0013),
 * prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { ProfileContent } from './model';

export const careerProfile = tenantTable('career_profile', {
  personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  reviewedAt: instantColumn('reviewed_at'),
  version: integer('version').notNull().default(1),
  content: classified(jsonb('content').$type<ProfileContent>().notNull(), 'development'),
}, t => [unique('career_profile_person_unique').on(t.organizationId, t.personId)]);

export const careerProfileRevision = tenantTable('career_profile_revision', {
  personId: classified(idColumn('person_id').notNull(), 'development'),
  profileId: idColumn('profile_id').notNull(),
  version: integer('version').notNull(),
  content: classified(jsonb('content').$type<ProfileContent>().notNull(), 'development'),
}, (t, { reference }) => [reference(t.profileId, careerProfile), unique('career_profile_revision_version_unique').on(t.organizationId, t.profileId, t.version)]);
