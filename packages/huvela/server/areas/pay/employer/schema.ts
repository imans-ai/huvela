/**
 * Tables of operation group `employer` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_employer_settings`: the Timeline of Employer Pay Settings, one subject per Legal Entity
 *   and per Establishment, each row valid from a date: the pack's part (Brazil: tax classification
 *   for the Legal Entity; CNAE, FPAS, third-party code, RAT and FAP by year for an Establishment).
 *   No personal data.
 * - `pay_tax_allocation`: a Tax Allocation of a Legal Entity (Brazil: the "lotação tributária"),
 *   with its code, kind, the Establishment it is the default of, its validity and the pack's part.
 *   Not a unit of the org chart. No personal data.
 * - `pay_tax_allocation_override`: the Timeline of a relationship's own Tax Allocation, for a worker
 *   allocated elsewhere than their Establishment's default (a client's works). `payroll_financial`.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';

export const EMPLOYER_SCOPES = ['legal_entity', 'establishment'] as const;
export type EmployerScope = (typeof EMPLOYER_SCOPES)[number];

export const payEmployerSettings = timelineTable('pay_employer_settings', {
  scope: enumColumn('scope', EMPLOYER_SCOPES).notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  packCode: text('pack_code'),
  packData: jsonb('pack_data').$type<Readonly<Record<string, string | boolean>>>().notNull().default({}),
});

export const payTaxAllocation = tenantTable('pay_tax_allocation', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  kind: text('kind'),
  /** The Establishment whose default it is; `null` for one used only by overrides. */
  establishmentId: idColumn('establishment_id'),
  isDefault: boolean('is_default').notNull().default(false),
  activeFrom: localDateColumn('active_from').notNull(),
  /** The first day it is no longer used; `null` while it is. */
  activeUntil: localDateColumn('active_until'),
  packCode: text('pack_code'),
  packData: jsonb('pack_data').$type<Readonly<Record<string, string | boolean>>>().notNull().default({}),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  unique('pay_tax_allocation_code_unique').on(table.organizationId, table.legalEntityId, table.code),
  index('pay_tax_allocation_establishment_idx').on(table.organizationId, table.establishmentId),
]);

export const payTaxAllocationOverride = timelineTable('pay_tax_allocation_override', {
  /** `null` from a day: back to the Establishment's default. */
  allocationId: classified(idColumn('allocation_id'), 'payroll_financial'),
}, (table, { reference }) => [
  reference(table.allocationId, payTaxAllocation),
]);
