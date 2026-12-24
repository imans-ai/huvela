import { boolean, foreignKey, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { CATEGORIES, KINDS, type Figures } from './model';

export const wellbeingProgramme = tenantTable('wellbeing_programme', {
  title: text('title').notNull(),
  description: text('description').notNull(),
  category: enumColumn('category', CATEGORIES).notNull(),
  kind: enumColumn('kind', KINDS).notNull(),
  audienceVersionId: idColumn('audience_version_id').notNull(),
  providerId: idColumn('provider_id').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on').notNull(),
  link: text('link'),
  capacity: integer('capacity'),
  collectionId: idColumn('collection_id'),
  interestClosed: boolean('interest_closed').notNull().default(false),
  version: integer('version').notNull().default(1),
});

export const wellbeingEnrolment = tenantTable('wellbeing_enrolment', {
  programmeId: idColumn('programme_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'directory'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'directory'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  state: enumColumn('state', ['enrolled', 'waiting', 'withdrawn']).notNull(),
}, t => [
  unique('wellbeing_enrolment_person_unique').on(t.organizationId, t.programmeId, t.personId),
  foreignKey({ name: 'wellbeing_enrolment_programme_fk', columns: [t.organizationId, t.programmeId], foreignColumns: [wellbeingProgramme.organizationId, wellbeingProgramme.id] }),
]);

export const wellbeingProviderReport = tenantTable('wellbeing_provider_report', {
  programmeId: idColumn('programme_id').notNull(),
  year: integer('year').notNull(),
  quarter: integer('quarter').notNull(),
  figures: jsonb('figures').$type<Figures>().notNull(),
  sourceDocumentId: idColumn('source_document_id').notNull(),
}, t => [
  unique('wellbeing_provider_report_quarter_unique').on(t.organizationId, t.programmeId, t.year, t.quarter),
  foreignKey({ name: 'wellbeing_provider_report_programme_fk', columns: [t.organizationId, t.programmeId], foreignColumns: [wellbeingProgramme.organizationId, wellbeingProgramme.id] }),
]);
