/**
 * Tables of operation group `configuration` of the `recruiting` area, in the `huvela` schema (ADR
 * 0013), prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 *
 * - `recruiting_settings`: one row per Organization (absent: the defaults), with its settings.
 * - `recruiting_pipeline_template` and its stages: a named, ordered list of stages over the closed
 *   stage kinds, copied onto an Opening when it opens. Stages are replaced as a whole.
 * - `recruiting_close_reason`: why a Candidacy closes, with its outcome and class; the starter
 *   reasons carry no name (their copy is in the locale files), a reason an Organization adds does.
 *
 * Nothing here is personal data.
 */
import { boolean, integer, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import { CLOSE_OUTCOMES, REASON_CLASSES, REQUISITION_APPROVAL, STAGE_KINDS } from './domain/model';

export const INTERNAL_POSTING_SCOPES = ['legal_entity', 'organization'] as const;
export const PLAN_ENFORCEMENT = ['off', 'warn', 'require'] as const;

export const recruitingSettings = tenantTable('recruiting_settings', {
  requisitionApproval: enumColumn('requisition_approval', REQUISITION_APPROVAL).notNull().default('required'),
  internalPostingScope: enumColumn('internal_posting_scope', INTERNAL_POSTING_SCOPES).notNull().default('legal_entity'),
  planEnforcement: enumColumn('plan_enforcement', PLAN_ENFORCEMENT).notNull().default('off'),
  confidentialByDefault: boolean('confidential_by_default').notNull().default(false),
  identityHiddenUntil: enumColumn('identity_hidden_until', STAGE_KINDS),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recruiting_settings_organization_unique').on(table.organizationId),
]);

export const recruitingPipelineTemplate = tenantTable('recruiting_pipeline_template', {
  name: text('name').notNull(),
  description: text('description'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
});

export const recruitingPipelineTemplateStage = tenantTable('recruiting_pipeline_template_stage', {
  templateId: idColumn('template_id').notNull(),
  kind: enumColumn('kind', STAGE_KINDS).notNull(),
  name: text('name').notNull(),
  ordinal: integer('ordinal').notNull(),
  /** Business days a Candidacy is expected to stay in the stage; `null`: no clock. */
  expectedDays: integer('expected_days'),
}, (table, { reference }) => [
  reference(table.templateId, recruitingPipelineTemplate, { onDelete: 'cascade' }),
  unique('recruiting_pipeline_template_stage_ordinal_unique').on(table.organizationId, table.templateId, table.ordinal),
]);

export const recruitingCloseReason = tenantTable('recruiting_close_reason', {
  code: text('code').notNull(),
  /** `null` for a starter reason, named by `huvela.recruiting.configuration.close_reasons.<code>`. */
  name: text('name'),
  outcome: enumColumn('outcome', CLOSE_OUTCOMES).notNull(),
  reasonClass: enumColumn('reason_class', REASON_CLASSES).notNull(),
  requiresNote: boolean('requires_note').notNull().default(false),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
}, table => [
  unique('recruiting_close_reason_code_unique').on(table.organizationId, table.code),
]);
