/**
 * Tables of operation group `tax` of the `pay` area, in the `huvela` schema (ADR 0013), prefixed
 * `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_tax_profile`: the Timeline of a relationship's Tax Profile: the standing facts the
 *   processor needs, typed by the pack serving the Legal Entity (Brazil: concurrent employment and
 *   how the worker contributes). `payroll_financial`. Union affiliation is never stored here.
 * - `pay_declaration`: a Pay Declaration of a relationship for one Pay Period (Brazil: the
 *   remuneration earned at other employers, for the social-security ceiling), with its kind, the
 *   pack's part, the Document that proves it and the day it was declared. An Input Fact of that
 *   period only: last month's declaration never becomes this month's. `payroll_financial`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';

export const payTaxProfile = timelineTable('pay_tax_profile', {
  packCode: text('pack_code'),
  packData: classified(jsonb('pack_data').$type<Readonly<Record<string, string | boolean>>>().notNull().default({}), 'payroll_financial'),
});

export const payDeclaration = tenantTable('pay_declaration', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: text('kind').notNull(),
  /** The first day of the Pay Period it is for. */
  periodStart: localDateColumn('period_start').notNull(),
  packCode: text('pack_code'),
  ...classified({
    packData: jsonb('pack_data').$type<Readonly<Record<string, string | boolean>>>().notNull().default({}),
    declaredOn: localDateColumn('declared_on').notNull(),
    evidenceDocumentId: idColumn('evidence_document_id'),
  }, 'payroll_financial'),
  recordedBy: text('recorded_by').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  unique('pay_declaration_period_unique').on(table.organizationId, table.relationshipId, table.kind, table.periodStart),
]);
