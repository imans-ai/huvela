/**
 * Tables of operation group `openings` of the `recruiting` area, in the `huvela` schema (ADR 0013),
 * prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_opening`: one selection process, drawing from exactly one requisition, whose Legal
 *   Entity and unit it copies so its lists filter by Grant scope; confidential or not; its pipeline
 *   revision counts the edits of its stages.
 * - `recruiting_opening_member`: the hiring team: a Person in a role over a dated interval
 *   (`valid_to` is the first day it no longer holds, ADR 0006), evaluated as of today; the source
 *   of the `recruiting.hiring_team` Involvement Rule.
 * - `recruiting_opening_stage`: the Opening's own copy of a Pipeline Template's stages, renamed and
 *   reordered in place, retired and never deleted.
 * - `recruiting_selection_criterion`: what the selection checks: a requirement (with the months of
 *   experience in the same activity it may state) or something assessed, with an optional
 *   competency reference snapshotted from the `recruiting.competencies` port.
 *
 * A team member is a Person of the people area, referenced by id without a foreign key; their
 * membership is classified `employment` (who works on whose hiring).
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { STAGE_KINDS } from '../configuration/domain/model';
import { recruitingPipelineTemplate } from '../configuration/schema';
import { recruitingRequisition } from '../requisitions/schema';
import { CRITERION_KINDS, DECISION_RIGHTS, OPENING_STATES, TEAM_ROLES } from './domain/model';
import type { Id } from '../../../kernel/ids';
import type { ChecklistReceipt, PostingContent, PublishedRule } from './posting-content';

export const AFFIRMATIVE_MODES = ['none', 'preferential', 'exclusive'] as const;

export interface StageKitBinding {
  readonly kitVersionId: Id;
  readonly criteria: readonly { readonly questionId: string; readonly criterionId: Id }[];
}

export const POSTING_AUDIENCES = ['internal', 'public'] as const;

export const recruitingPosting = tenantTable('recruiting_posting', {
  openingId: idColumn('opening_id').notNull(),
  audience: enumColumn('audience', POSTING_AUDIENCES).notNull(),
  draft: jsonb('draft').$type<PostingContent>().notNull(),
  publishedId: idColumn('published_id'),
  revision: integer('revision').notNull().default(0),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  unique('recruiting_posting_audience_unique').on(table.organizationId, table.openingId, table.audience),
]);

export const recruitingPostingVersion = tenantTable('recruiting_posting_version', {
  postingId: idColumn('posting_id').notNull(),
  number: integer('number').notNull(),
  content: jsonb('content').$type<PostingContent>().notNull(),
  rules: jsonb('rules').$type<readonly PublishedRule[]>().notNull(),
  collectionId: idColumn('collection_id'),
  formVersionId: idColumn('form_version_id'),
  checklist: jsonb('checklist').$type<ChecklistReceipt>().notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: text('published_by').notNull(),
}, (table, { reference }) => [
  reference(table.postingId, recruitingPosting),
  unique('recruiting_posting_version_number_unique').on(table.organizationId, table.postingId, table.number),
]);

export const recruitingOpening = tenantTable('recruiting_opening', {
  number: text('number').notNull(),
  requisitionId: idColumn('requisition_id').notNull(),
  title: text('title').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unitId: idColumn('unit_id').notNull(),
  state: enumColumn('state', OPENING_STATES).notNull().default('open'),
  confidential: boolean('confidential').notNull().default(false),
  identityHiddenUntil: enumColumn('identity_hidden_until', STAGE_KINDS),
  affirmativeMode: enumColumn('affirmative_mode', AFFIRMATIVE_MODES).notNull().default('none'),
  targetGroups: jsonb('target_groups').$type<readonly string[]>().notNull().default([]),
  templateId: idColumn('template_id'),
  pipelineRevision: integer('pipeline_revision').notNull().default(1),
  decisionRight: enumColumn('decision_right', DECISION_RIGHTS).notNull().default('hiring_manager'),
  decisionPolicyRevision: integer('decision_policy_revision').notNull().default(1),
  openedAt: instantColumn('opened_at'),
  openedBy: text('opened_by').notNull(),
  pausedReason: text('paused_reason'),
  closedAt: instantColumn('closed_at'),
  closedReason: text('closed_reason'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.requisitionId, recruitingRequisition),
  reference(table.templateId, recruitingPipelineTemplate),
  unique('recruiting_opening_number_unique').on(table.organizationId, table.number),
  index('recruiting_opening_requisition_idx').on(table.organizationId, table.requisitionId),
]);

export const recruitingOpeningMember = tenantTable('recruiting_opening_member', {
  openingId: idColumn('opening_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  role: enumColumn('role', TEAM_ROLES).notNull(),
  lead: boolean('lead').notNull().default(false),
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
  addedBy: text('added_by').notNull(),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  index('recruiting_opening_member_person_idx').on(table.organizationId, table.personId),
  index('recruiting_opening_member_opening_idx').on(table.organizationId, table.openingId),
]);

export const recruitingOpeningStage = tenantTable('recruiting_opening_stage', {
  openingId: idColumn('opening_id').notNull(),
  kind: enumColumn('kind', STAGE_KINDS).notNull(),
  name: text('name').notNull(),
  ordinal: integer('ordinal').notNull(),
  expectedDays: integer('expected_days'),
  kitBinding: jsonb('kit_binding').$type<StageKitBinding>(),
  retiredAt: instantColumn('retired_at'),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  index('recruiting_opening_stage_opening_idx').on(table.organizationId, table.openingId),
]);

export const recruitingSelectionCriterion = tenantTable('recruiting_selection_criterion', {
  openingId: idColumn('opening_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  kind: enumColumn('kind', CRITERION_KINDS).notNull(),
  /** For a requirement: the months of experience in the same activity it asks for. */
  monthsInActivity: integer('months_in_activity'),
  /** The competency the criterion refers to, as the port answered when it was saved. */
  competencyId: idColumn('competency_id'),
  competencyLabel: text('competency_label'),
  competencyVersion: text('competency_version'),
  ordinal: integer('ordinal').notNull(),
  retiredAt: instantColumn('retired_at'),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  index('recruiting_selection_criterion_opening_idx').on(table.organizationId, table.openingId),
]);
