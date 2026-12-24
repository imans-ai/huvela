/**
 * Tables of operation group `possibilities` of the `career` area, in the `huvela` schema (ADR
 * 0013), prefixed `career_`. Re-exported by the area's `schema.ts`.
 */
import { integer, text, unique } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { linkKinds } from './domain/paths';

export const careerLink = tenantTable('career_link', {
  fromJobId: idColumn('from_job_id').notNull(), toJobId: idColumn('to_job_id').notNull(), kind: enumColumn('kind', linkKinds).notNull(),
  note: text('note'), typicalExperience: text('typical_experience'), validFrom: localDateColumn('valid_from').notNull(), validTo: localDateColumn('valid_to'),
  version: integer('version').notNull().default(1),
}, t => [unique('career_link_pair_date_unique').on(t.organizationId, t.fromJobId, t.toJobId, t.validFrom)]);
