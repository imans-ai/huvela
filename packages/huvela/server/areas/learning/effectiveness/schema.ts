import { boolean, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { learningItem, learningItemVersion } from '../catalogue/schema';

export const learningReaction = tenantTable('learning_reaction', {
  itemVersionId: idColumn('item_version_id').notNull(), collectionId: idColumn('collection_id').notNull(),
  closed: boolean('closed').notNull().default(false),
}, (t, { reference }) => [reference(t.itemVersionId, learningItemVersion), uniqueIndex('learning_reaction_version_unique').on(t.organizationId, t.itemVersionId)]);

export const learningFollowup = tenantTable('learning_followup', {
  recordId: classified(idColumn('record_id').notNull(), 'development'),
  personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  collectionId: classified(idColumn('collection_id'), 'development'),
  dueOn: classified(localDateColumn('due_on').notNull(), 'development'),
  version: integer('version').notNull().default(1),
}, t => [uniqueIndex('learning_followup_record_unique').on(t.organizationId, t.recordId)]);

export const learningEffectivenessSettings = tenantTable('learning_effectiveness_settings', {
  followupDays: integer('followup_days').notNull(), version: integer('version').notNull().default(1),
}, t => [uniqueIndex('learning_effectiveness_settings_org_unique').on(t.organizationId)]);

export const learningEffectivenessNote = tenantTable('learning_effectiveness_note', {
  itemId: idColumn('item_id').notNull(), intendedOutcome: text('intended_outcome').notNull(), note: text('note').notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.itemId, learningItem), uniqueIndex('learning_effectiveness_note_item_unique').on(t.organizationId, t.itemId)]);
