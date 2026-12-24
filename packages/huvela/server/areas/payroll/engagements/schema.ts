/**
 * Tables of operation group `engagements` of the `payroll` area, prefixed `payroll_`. Migration
 * `0601`.
 *
 * - `payroll_engagement`: a dated Processor Engagement of a Legal Entity: `external` (the
 *   accounting office or payroll system that processes, named) or `pack_engine` (later), optionally
 *   narrowed to some Run Kinds. Copied onto each run when it opens. No personal data.
 * - `payroll_processor_code`: the processor's own code of a Pay Element under one engagement, dated,
 *   so a change of accountant keeps the history. No personal data.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const ENGAGEMENT_KINDS = ['external', 'pack_engine'] as const;
export type EngagementKind = (typeof ENGAGEMENT_KINDS)[number];

export const payrollEngagement = tenantTable('payroll_engagement', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', ENGAGEMENT_KINDS).notNull(),
  /** The External Party that processes, as the Organization names it. */
  processorName: text('processor_name').notNull(),
  processorPartyId: idColumn('processor_party_id'),
  /** The Run Kinds it covers; `null` for every kind. */
  runKinds: jsonb('run_kinds').$type<readonly string[] | null>(),
  validFrom: localDateColumn('valid_from').notNull(),
  /** The last day it is in force, inclusive; `null` while open. */
  validUntil: localDateColumn('valid_until'),
  note: text('note'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  index('payroll_engagement_entity_idx').on(table.organizationId, table.legalEntityId, table.validFrom),
]);

export const payrollProcessorCode = tenantTable('payroll_processor_code', {
  engagementId: idColumn('engagement_id').notNull(),
  elementId: idColumn('element_id').notNull(),
  code: text('code').notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  validUntil: localDateColumn('valid_until'),
}, (table, { reference }) => [
  reference(table.engagementId, payrollEngagement),
  unique('payroll_processor_code_unique').on(table.organizationId, table.engagementId, table.elementId, table.validFrom),
]);
