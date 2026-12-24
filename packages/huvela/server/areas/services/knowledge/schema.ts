import { boolean, foreignKey, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { servicesDesk } from '../desk/schema';
import { ARTICLE_READERS, type ArticleStage, type DraftText } from './content';

export const servicesArticle = tenantTable('services_article', {
  key: text('key').notNull(),
  deskId: idColumn('desk_id').notNull(),
  stewardId: classified(idColumn('steward_id'), 'employment'),
  category: text('category'),
  readers: enumColumn('readers', ARTICLE_READERS).notNull().default('everyone'),
  stages: jsonb('stages').$type<readonly ArticleStage[]>().notNull().default(['worker']),
  audienceVersionId: idColumn('audience_version_id'),
  serviceKeys: jsonb('service_keys').$type<readonly string[]>().notNull().default([]),
  policyIds: jsonb('policy_ids').$type<readonly Id[]>().notNull().default([]),
  featured: boolean('featured').notNull().default(false),
  retired: boolean('retired').notNull().default(false),
  version: integer('version').notNull().default(1),
}, t => [
  unique('services_article_key_unique').on(t.organizationId, t.key),
  foreignKey({ name: 'services_article_desk_fk', columns: [t.organizationId, t.deskId], foreignColumns: [servicesDesk.organizationId, servicesDesk.id] }),
]);

export const servicesArticleEdition = tenantTable('services_article_edition', {
  articleId: idColumn('article_id').notNull(),
  locale: text('locale').notNull(),
  draft: classified(jsonb('draft').$type<DraftText>(), 'employment'),
  submitted: boolean('submitted').notNull().default(false),
  currentId: idColumn('current_id'),
  revision: integer('revision').notNull().default(0),
}, t => [
  unique('services_article_edition_locale_unique').on(t.organizationId, t.articleId, t.locale),
  foreignKey({ name: 'services_article_edition_article_fk', columns: [t.organizationId, t.articleId], foreignColumns: [servicesArticle.organizationId, servicesArticle.id] }),
]);

export const servicesArticleVersion = tenantTable('services_article_version', {
  editionId: idColumn('edition_id').notNull(),
  revision: integer('revision').notNull(),
  content: classified(jsonb('content').$type<DraftText>(), 'employment').notNull(),
  publishedBy: classified(text('published_by'), 'employment').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  reviewBy: localDateColumn('review_by').notNull(),
  validUntil: localDateColumn('valid_until'),
  searchTitle: text('search_title').notNull(),
  searchText: text('search_text').notNull(),
}, t => [
  unique('services_article_version_revision_unique').on(t.organizationId, t.editionId, t.revision),
  foreignKey({ name: 'services_article_version_edition_fk', columns: [t.organizationId, t.editionId], foreignColumns: [servicesArticleEdition.organizationId, servicesArticleEdition.id] }),
]);

export const servicesArticleFeedback = tenantTable('services_article_feedback', {
  versionId: idColumn('version_id').notNull(),
  personId: classified(idColumn('person_id'), 'employment').notNull(),
  helpful: classified(boolean('helpful'), 'employment').notNull(),
  comment: classified(text('comment'), 'employment'),
  submittedAt: instantColumn('submitted_at').notNull(),
  retentionTracked: boolean('retention_tracked').notNull().default(false),
}, t => [
  unique('services_article_feedback_person_unique').on(t.organizationId, t.versionId, t.personId),
  foreignKey({ name: 'services_article_feedback_version_fk', columns: [t.organizationId, t.versionId], foreignColumns: [servicesArticleVersion.organizationId, servicesArticleVersion.id] }),
]);

export const servicesArticleReviewItem = tenantTable('services_article_review_item', {
  articleId: idColumn('article_id').notNull(),
  referenceId: idColumn('reference_id').notNull(),
  policyId: idColumn('policy_id'),
  occurredAt: instantColumn('occurred_at').notNull(),
}, t => [
  unique('services_article_review_item_reference_unique').on(t.organizationId, t.articleId, t.referenceId),
  foreignKey({ name: 'services_article_review_item_article_fk', columns: [t.organizationId, t.articleId], foreignColumns: [servicesArticle.organizationId, servicesArticle.id] }),
]);

export const servicesArticleAnswered = tenantTable('services_article_answered', {
  versionId: idColumn('version_id').notNull(),
  on: localDateColumn('on').notNull(),
  count: integer('count').notNull(),
}, t => [
  unique('services_article_answered_day_unique').on(t.organizationId, t.versionId, t.on),
  foreignKey({ name: 'services_article_answered_version_fk', columns: [t.organizationId, t.versionId], foreignColumns: [servicesArticleVersion.organizationId, servicesArticleVersion.id] }),
]);
