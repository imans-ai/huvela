import { doublePrecision, integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const JUDGEMENTS = ['effective', 'insufficient', 'unknown'] as const;

export const insightsPlanFinding = tenantTable('insights_plan_finding', {
  // The row's id is the kernel plan id. The finding is inserted first for the origin's predicate.
  baselineResultId: idColumn('baseline_result_id').notNull(),
  metric: text('metric').notNull(),
  definitionVersion: integer('definition_version').notNull(),
  finding: classified(text('finding').notNull(), 'employment'),
  hypothesis: classified(text('hypothesis'), 'employment'),
  target: doublePrecision('target'),
  reviewOn: localDateColumn('review_on').notNull(),
});

export const insightsPlanReview = tenantTable('insights_plan_review', {
  planId: idColumn('plan_id').notNull(),
  on: localDateColumn('review_on').notNull(),
  observation: classified(text('observation').notNull(), 'employment'),
  judgement: enumColumn('judgement', JUDGEMENTS).notNull(),
  followUpResultId: idColumn('follow_up_result_id').notNull(),
  definitionChanged: enumColumn('definition_changed', ['yes', 'no']).notNull(),
  baselineHeadcountId: idColumn('baseline_headcount_id'),
  followUpHeadcountId: idColumn('follow_up_headcount_id'),
}, (table, { reference }) => [
  reference(table.planId, insightsPlanFinding),
  unique('insights_plan_review_day_unique').on(table.organizationId, table.planId, table.on),
]);
