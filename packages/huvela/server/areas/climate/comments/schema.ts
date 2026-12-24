import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import { climateRound } from '../rounds/schema';

export const DECISIONS = ['released', 'redacted', 'withheld'] as const;
export const REASONS = ['identifies_author', 'identifies_other', 'abusive', 'off_topic'] as const;

export const climateCommentReviewers = tenantTable('climate_comment_reviewers', {
  roundId: idColumn('round_id').notNull(),
  personIds: classified(jsonb('person_ids').$type<readonly string[]>().notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  unique('climate_comment_reviewers_round_unique').on(table.organizationId, table.roundId),
]);

export const climateCommentSettings = tenantTable('climate_comment_settings', {
  strict: boolean('strict').notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('climate_comment_settings_org_unique').on(table.organizationId)]);

export const climateCommentReview = tenantTable('climate_comment_review', {
  roundId: idColumn('round_id').notNull(),
  // Opaque questionnaire text handle, not a response or Person key. Survives disposal of originals.
  ref: idColumn('text_ref').notNull(),
  item: text('item').notNull(),
  status: enumColumn('status', DECISIONS),
  rendition: classified(text('rendition'), 'employment'),
  reason: enumColumn('reason', REASONS),
  themes: jsonb('themes').$type<readonly string[]>().notNull().default([]),
  tags: classified(jsonb('tags').$type<readonly string[]>().notNull().default([]), 'employment'),
  risk: boolean('risk').notNull().default(false),
  forwarded: boolean('forwarded').notNull().default(false),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.roundId, climateRound),
  unique('climate_comment_review_ref_unique').on(table.organizationId, table.roundId, table.ref),
]);
