/**
 * Tables of operation group `moves` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 */
import { jsonb, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, tenantTable } from '../../../db/schema/columns';
import { journeysJourney } from '../engine/schema';
import type { KitLine } from './ports';

export const journeysMoveKit = tenantTable('journeys_move_kit', {
  journeyId: idColumn('journey_id').notNull(),
  ...classified({ lines: jsonb('lines').$type<readonly KitLine[]>().notNull() }, 'employment'),
}, (table, { reference }) => [
  reference(table.journeyId, journeysJourney),
  unique('journeys_move_kit_journey_unique').on(table.organizationId, table.journeyId),
]);
