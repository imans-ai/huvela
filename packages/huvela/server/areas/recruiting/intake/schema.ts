/**
 * Tables of operation group `intake` of the `recruiting` area, in the `huvela` schema (ADR 0013),
 * prefixed `recruiting_`. Re-exported by the area's `schema.ts`.
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import { recruitingOpening } from '../openings/schema';

export const INTAKE_CHANNELS = ['referral', 'import'] as const;
export const INTAKE_STATES = ['received', 'confirmed', 'accepted', 'discarded', 'lapsed'] as const;

export const recruitingIntake = tenantTable('recruiting_intake', {
  channel: enumColumn('channel', INTAKE_CHANNELS).notNull(),
  state: enumColumn('state', INTAKE_STATES).notNull().default('received'),
  openingId: idColumn('opening_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unitId: idColumn('unit_id'),
  ...classified({
    name: text('name'), email: text('email'), phone: text('phone'), note: text('note'), referrerId: idColumn('referrer_id'),
    personId: idColumn('person_id'), candidacyId: idColumn('candidacy_id'),
  }, 'recruitment'),
  importRunId: idColumn('import_run_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.openingId, recruitingOpening),
  index('recruiting_intake_queue_idx').on(table.organizationId, table.state, table.id),
  index('recruiting_intake_referrer_idx').on(table.organizationId, table.referrerId),
]);
