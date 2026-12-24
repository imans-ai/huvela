import { integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';

export const issuanceSitting = tenantTable('issuance_sitting', {
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  performedBy: classified(text('performed_by').notNull(), 'employment'),
  performedAt: classified(instantColumn('performed_at').notNull(), 'employment'),
  place: classified(text('place').notNull(), 'employment'),
  version: integer('version').notNull(),
});

export const issuanceLine = tenantTable('issuance_line', {
  issuanceId: idColumn('issuance_id').notNull(),
  source: text('source').notNull(),
  ownerRef: classified(idColumn('owner_ref').notNull(), 'employment'),
  label: classified(text('label').notNull(), 'employment'),
  kind: classified(text('kind').notNull(), 'employment'),
  quantity: classified(integer('quantity').notNull(), 'employment'),
  size: classified(text('size'), 'employment'),
  acceptanceId: classified(idColumn('acceptance_id'), 'employment'),
  disposition: classified(text('disposition').$type<'disputed' | 'self' | 'on_behalf' | 'refused' | 'unable'>(), 'employment'),
}, (t, { reference }) => [reference(t.issuanceId, issuanceSitting), unique('issuance_line_owner_unique').on(t.organizationId, t.source, t.ownerRef)]);
