import { index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const indicatorKinds = ['number', 'percentage', 'currency'] as const;
export const indicatorDirections = ['higher_better', 'lower_better', 'band'] as const;
export const readingSources = ['manual', 'import', 'integration'] as const;
export const indicatorCadences = ['weekly', 'monthly', 'quarterly'] as const;

export const goalsIndicator = tenantTable('goals_indicator', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  kind: enumColumn('kind', indicatorKinds).notNull(),
  direction: enumColumn('direction', indicatorDirections).notNull(),
  unitLabel: text('unit_label'),
  currency: text('currency'),
  ownerUnitId: idColumn('owner_unit_id'),
  cadence: enumColumn('cadence', indicatorCadences).notNull(),
  attentionLower: text('attention_lower'),
  attentionUpper: text('attention_upper'),
  smallPopulationJustification: text('small_population_justification'),
  version: integer('version').notNull().default(1),
}, table => [uniqueIndex('goals_indicator_code_unique').on(table.organizationId, table.code)]);

export const goalsIndicatorMaintainer = tenantTable('goals_indicator_maintainer', {
  indicatorId: idColumn('indicator_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.indicatorId, goalsIndicator),
  uniqueIndex('goals_indicator_maintainer_unique').on(table.organizationId, table.indicatorId, table.relationshipId),
]);

export const goalsIndicatorReading = tenantTable('goals_indicator_reading', {
  indicatorId: idColumn('indicator_id').notNull(),
  observedOn: localDateColumn('observed_on').notNull(),
  value: text('value').notNull(),
  sourceKind: enumColumn('source_kind', readingSources).notNull(),
  sourceRef: text('source_ref').notNull(),
  recorder: classified(text('recorder').notNull(), 'directory'),
  supersedesId: idColumn('supersedes_id'),
  reason: text('reason'),
}, (table, { reference }) => [
  reference(table.indicatorId, goalsIndicator),
  uniqueIndex('goals_indicator_reading_supersedes_unique').on(table.organizationId, table.supersedesId),
  index('goals_indicator_reading_date_idx').on(table.organizationId, table.indicatorId, table.observedOn),
]);
