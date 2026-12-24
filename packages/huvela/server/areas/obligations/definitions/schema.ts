/**
 * Tables of operation group `definitions` of the `obligations` area, in the `huvela` schema (ADR
 * 0013), prefixed `obligations_`. Re-exported by the area's `schema.ts`.
 *
 * - `obligations_definition`: an Obligation Definition the Organization enters: name, Agenda
 *   Family, counterparty, the Legal Entities it applies to (all when empty), what it answers (a
 *   month, a year, or a subject event such as an admission or a run), the day its rule counts from,
 *   the deadline rule, lead time, the evidence that completes it, legal reference and active range.
 *   Always waivable. The pack's definitions are a Statutory Dataset and are never copied here.
 *   Holds no personal data.
 * - `obligations_filer_cell` and `obligations_filer_setting`: the "who files" setting, a Timeline
 *   per Legal Entity and Filing Family (an open code the pack declares), `processor` when no row is
 *   in force.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { COMPLETION_EVIDENCE } from '../register/domain/obligation';
import { ANCHORS, FILERS, ORGANIZATION_TRIGGERS } from './domain/definitions';
import type { DeadlineRuleData } from './ports';

export const obligationsDefinition = tenantTable('obligations_definition', {
  /** `org.<snake_case>`, unique in the Organization. */
  code: text('code').notNull(),
  name: text('name').notNull(),
  family: text('family').notNull(),
  counterparty: text('counterparty').notNull(),
  /** The Legal Entities it applies to; empty for every one. */
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly string[]>().notNull().default([]),
  trigger: enumColumn('trigger', ORGANIZATION_TRIGGERS).notNull(),
  /** The month of a yearly definition (1 to 12); `null` otherwise. */
  recurrenceMonth: integer('recurrence_month'),
  anchor: enumColumn('anchor', ANCHORS).notNull(),
  rule: jsonb('rule').$type<DeadlineRuleData>().notNull(),
  leadDays: integer('lead_days').notNull().default(5),
  completion: enumColumn('completion', COMPLETION_EVIDENCE).notNull(),
  waivable: boolean('waivable').notNull().default(true),
  legalReference: text('legal_reference'),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day it no longer applies; `null` while it does. */
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  unique('obligations_definition_code_unique').on(table.organizationId, table.code),
]);

export const obligationsFilerCell = tenantTable('obligations_filer_cell', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  filingFamily: text('filing_family').notNull(),
  /** Raised by every new version, for `If-Match`. */
  version: integer('version').notNull().default(0),
}, table => [
  unique('obligations_filer_cell_unique').on(table.organizationId, table.legalEntityId, table.filingFamily),
  index('obligations_filer_cell_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const obligationsFilerSetting = timelineTable('obligations_filer_setting', {
  filer: enumColumn('filer', FILERS).notNull(),
  externalPartyId: idColumn('external_party_id'),
}, (table, { reference }) => [reference(table.subjectId, obligationsFilerCell)]);
