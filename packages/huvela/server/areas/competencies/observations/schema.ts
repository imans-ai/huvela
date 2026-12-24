/**
 * Tables of operation group `observations` of the `competencies` area
 * (ADR 0120), in the `huvela` schema (ADR 0013), prefixed `competencies_`. Re-exported by the
 * area's `schema.ts`.
 *
 * - `competencies_observation`: a Competency Observation, immutable: a Person, a competency
 *   version, the source (`self_declared`, `learning_completed`, `experience`, `selection`), the
 *   record it came from (kind and id, unique per Person, competency and source), a note and the
 *   date it was observed. It has no level and never changes the Competency Standing. Data Class
 *   `development` (ADR 0123), Person-level: read through the Person's relationships.
 * - `competencies_reference_person`: the opt-in label a Person sets on a knowledge or skill
 *   competency, from a date, confirmed on a date (stale a year later), revoked by its holder. Data
 *   Class `directory`: the person publishes it.
 * - `competencies_tag_mapping`: a recruiting tag the Organization mapped to a competency, so that
 *   the hiring hand-over (`adoptFromHiring`) turns confirmed tags into `selection` Observations.
 */
import { sql } from 'drizzle-orm';
import { check, index, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { competenciesCompetency, competenciesCompetencyVersion } from '../schema';

/** Where an Observation comes from; each source has one writer (ADR 0120). */
export const OBSERVATION_SOURCES = ['self_declared', 'learning_completed', 'experience', 'selection'] as const;
export type ObservationSource = (typeof OBSERVATION_SOURCES)[number];

export const competenciesObservation = tenantTable('competencies_observation', {
  personId: idColumn('person_id').notNull(),
  competencyId: idColumn('competency_id').notNull(),
  competencyVersionId: idColumn('competency_version_id').notNull(),
  source: classified(enumColumn('source', OBSERVATION_SOURCES).notNull(), 'development'),
  /** The record the Observation came from (`learning.training_record`, `recruiting.handover`); the empty string for a self-declaration. */
  refKind: classified(text('ref_kind').notNull(), 'development'),
  refId: classified(text('ref_id').notNull(), 'development'),
  note: classified(text('note'), 'development'),
  observedOn: classified(localDateColumn('observed_on').notNull(), 'development'),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.competencyId, competenciesCompetency),
  reference(table.competencyVersionId, competenciesCompetencyVersion),
  index('competencies_observation_person_idx').on(table.organizationId, table.personId),
  unique('competencies_observation_ref_unique').on(table.organizationId, table.personId, table.competencyId, table.source, table.refKind, table.refId),
]);

export const competenciesReferencePerson = tenantTable('competencies_reference_person', {
  personId: idColumn('person_id').notNull(),
  competencyId: idColumn('competency_id').notNull(),
  since: classified(localDateColumn('since').notNull(), 'directory'),
  confirmedOn: classified(localDateColumn('confirmed_on').notNull(), 'directory'),
  revokedAt: instantColumn('revoked_at'),
}, (table, { reference }) => [
  reference(table.competencyId, competenciesCompetency),
  index('competencies_reference_person_competency_idx').on(table.organizationId, table.competencyId),
  index('competencies_reference_person_person_idx').on(table.organizationId, table.personId),
]);

export const competenciesTagMapping = tenantTable('competencies_tag_mapping', {
  /** The recruiting tag as typed, lowercased and trimmed. */
  tag: text('tag').notNull(),
  competencyId: idColumn('competency_id').notNull(),
}, (table, { reference }) => [
  reference(table.competencyId, competenciesCompetency),
  unique('competencies_tag_mapping_tag_unique').on(table.organizationId, table.tag),
  check('competencies_tag_mapping_tag_check', sql`"tag" <> ''`),
]);
