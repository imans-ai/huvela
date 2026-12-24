/**
 * Tables of operation group `alumni` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 */
import { sql } from 'drizzle-orm';
import { integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export const INTERESTS = ['news', 'openings', 'rehire_contact'] as const;
export type AlumniInterest = typeof INTERESTS[number];

export const journeysAlumniMembership = tenantTable('journeys_alumni_membership', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  acceptanceId: idColumn('acceptance_id').notNull(),
  state: enumColumn('state', ['active', 'withdrawn']).notNull(),
  expiresOn: localDateColumn('expires_on').notNull(),
  enrolledAt: instantColumn('enrolled_at').notNull(),
  confirmedAt: instantColumn('confirmed_at').notNull(),
  disposedAt: instantColumn('disposed_at'),
  version: integer('version').notNull().default(1),
  ...classified({ email: text('email'), phone: text('phone'), interests: jsonb('interests').$type<readonly AlumniInterest[]>() }, 'personal_identity'),
}, table => [
  unique('journeys_alumni_membership_acceptance_unique').on(table.organizationId, table.acceptanceId),
  uniqueIndex('journeys_alumni_membership_active_unique').on(table.organizationId, table.personId).where(sql`${table.state} = 'active'`),
]);
