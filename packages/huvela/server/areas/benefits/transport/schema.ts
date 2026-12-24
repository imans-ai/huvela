import { jsonb, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';

export interface TransportLine {
  readonly operator: string;
  readonly fare: string;
  readonly trips: number;
}

export const benefitsTransportDeclaration = tenantTable('benefits_transport_declaration', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'personal_identity'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  from: classified(localDateColumn('valid_from').notNull(), 'payroll_financial'),
  state: classified(enumColumn('state', ['uses', 'waives']).notNull(), 'payroll_financial'),
  addressId: classified(idColumn('address_id'), 'personal_identity'),
  lines: classified(jsonb('lines').$type<readonly TransportLine[]>().notNull(), 'personal_identity'),
  presentialDays: classified(jsonb('presential_days').$type<readonly number[]>().notNull(), 'payroll_financial'),
  acceptanceId: classified(idColumn('acceptance_id').notNull(), 'payroll_financial'),
  staleSince: classified(localDateColumn('stale_since'), 'payroll_financial'),
}, table => [
  unique('benefits_transport_declaration_start_unique').on(table.organizationId, table.relationshipId, table.from),
  unique('benefits_transport_declaration_acceptance_unique').on(table.organizationId, table.acceptanceId),
]);
