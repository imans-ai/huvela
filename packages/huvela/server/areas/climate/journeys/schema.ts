import { index, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { climateRound, climateSeries } from '../rounds/schema';

export const journeyStates = ['scheduled', 'admitted', 'coalesced', 'ineligible', 'unreachable', 'skipped_cap', 'expired'] as const;

export const climateJourneySeries = tenantTable('climate_journey_series', {
  seriesId: idColumn('series_id').notNull(),
  triggerKey: text('trigger_key').notNull(),
}, (table, { reference }) => [
  reference(table.seriesId, climateSeries),
  unique('climate_journey_series_series_unique').on(table.organizationId, table.seriesId),
]);

export const climateJourneyWindow = tenantTable('climate_journey_window', {
  seriesId: idColumn('series_id').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on').notNull(),
  roundId: idColumn('round_id').notNull(),
}, (table, { reference }) => [
  reference(table.seriesId, climateSeries),
  reference(table.roundId, climateRound),
  unique('climate_journey_window_start_unique').on(table.organizationId, table.seriesId, table.startsOn),
]);

export const climateJourneyOccurrence = tenantTable('climate_journey_occurrence', {
  seriesId: idColumn('series_id').notNull(),
  occurrenceKey: classified(text('occurrence_key').notNull(), 'employment'),
  milestone: text('milestone').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  dueOn: localDateColumn('due_on').notNull(),
  state: classified(enumColumn('state', journeyStates).notNull().default('scheduled'), 'employment'),
  roundId: idColumn('round_id'),
}, (table, { reference }) => [
  reference(table.seriesId, climateSeries),
  reference(table.roundId, climateRound),
  unique('climate_journey_occurrence_milestone_unique').on(table.organizationId, table.seriesId, table.occurrenceKey, table.milestone),
  index('climate_journey_occurrence_person_idx').on(table.organizationId, table.personId),
  index('climate_journey_occurrence_relationship_idx').on(table.organizationId, table.relationshipId),
]);
