/**
 * Tables of operation group `authorizations` of the `safety` area, in the `huvela` schema (ADR
 * 0013), prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface TrainingAttestation { certificationCode: string; from: LocalDate; until: LocalDate; reference: string; attestedBy: string }
export interface AuthorizationHold { from: LocalDate; until: LocalDate | null; reason: string }
export const scopeKinds = ['establishment', 'area', 'equipment'] as const;
export type Scope = { kind: typeof scopeKinds[number]; ref: Id };

export const safetyCriticalActivity = tenantTable('safety_critical_activity', {
  catalogItemId: idColumn('catalog_item_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  from: localDateColumn('valid_from').notNull(),
  training: jsonb('training').$type<string[]>().notNull(),
  equipment: jsonb('equipment').$type<string[]>().notNull(),
  medical: boolean('medical').notNull(),
}, t => [unique('safety_critical_activity_code_unique').on(t.organizationId, t.code)]);

export const safetyAuthorization = tenantTable('safety_authorization', {
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  activityId: classified(idColumn('activity_id').notNull(), 'employment'),
  scopeKind: classified(text('scope_kind').$type<Scope['kind']>().notNull(), 'employment'),
  scopeRef: classified(idColumn('scope_ref').notNull(), 'employment'),
  from: classified(localDateColumn('valid_from').notNull(), 'employment'),
  until: classified(localDateColumn('valid_until').notNull(), 'employment'),
  issuedOn: classified(localDateColumn('issued_on'), 'employment'),
  issuedBy: classified(text('issued_by'), 'employment'),
  letterId: classified(idColumn('letter_id'), 'employment'),
  requestId: classified(idColumn('request_id'), 'employment'),
  revokedOn: classified(localDateColumn('revoked_on'), 'employment'),
  holds: classified(jsonb('holds').$type<AuthorizationHold[]>().notNull(), 'employment'),
  attestations: classified(jsonb('attestations').$type<TrainingAttestation[]>().notNull(), 'employment'),
  version: integer('version').notNull(),
}, (t, { reference }) => [reference(t.activityId, safetyCriticalActivity),
  unique('safety_authorization_start_unique').on(t.organizationId, t.relationshipId, t.activityId, t.scopeKind, t.scopeRef, t.from)]);

export const safetyAuthorityNotice = tenantTable('safety_authority_notice', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  reference: text('reference').notNull(),
  authority: text('authority').notNull(),
  sentOn: localDateColumn('sent_on').notNull(),
}, t => [unique('safety_authority_notice_reference_unique').on(t.organizationId, t.legalEntityId, t.authority, t.reference)]);
