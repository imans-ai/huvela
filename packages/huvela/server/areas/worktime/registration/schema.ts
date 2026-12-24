/**
 * Tables of operation group `registration` of the `worktime` area, in the `huvela` schema (ADR
 * 0013), prefixed `worktime_`. Re-exported by the area's `schema.ts`.
 */
import { index, jsonb } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { InspectionManifest, StatutoryArtifact } from './statutory';

export const worktimeStatutoryFile = tenantTable('worktime_statutory_file', {
  establishmentId: idColumn('establishment_id').notNull(),
  periodId: idColumn('period_id').notNull(),
  issuedAt: instantColumn('issued_at').notNull(),
  artifact: classified(jsonb('artifact').$type<StatutoryArtifact & { inspectionManifest: InspectionManifest | null }>().notNull(), 'time'),
}, table => [index('worktime_statutory_file_period_idx').on(table.organizationId, table.establishmentId, table.periodId)]);
