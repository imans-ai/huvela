import { sql } from 'drizzle-orm';
import { index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { recruitingCandidacy } from '../candidacies/schema';
import { recruitingRequisitionSlot } from '../requisitions/schema';
import type { OfferTerms } from './terms';

export const OPEN_STATES = ['draft', 'pending_approval', 'approved', 'sent'] as const;
export const OFFER_STATES = [...OPEN_STATES, 'accepted', 'declined', 'expired', 'withdrawn', 'voided'] as const;

export const recruitingOffer = tenantTable('recruiting_offer', {
  candidacyId: idColumn('candidacy_id').notNull(),
  slotId: idColumn('slot_id').notNull(),
  ...classified({
    state: enumColumn('state', OFFER_STATES).notNull(),
    revision: integer('revision').notNull(),
    approvalCaseId: idColumn('approval_case_id'),
    authorisation: enumColumn('authorisation', ['approval', 'direct']),
    sentAt: instantColumn('sent_at'),
    responseAt: instantColumn('response_at'),
    responseMeans: text('response_means'),
    reason: text('reason'),
    initiator: enumColumn('initiator', ['organization', 'candidate']),
    relationshipId: idColumn('relationship_id'),
    hiringCaseId: idColumn('hiring_case_id'),
  }, 'recruitment'),
  ...classified({
    letterId: idColumn('letter_id'),
    evidenceId: idColumn('evidence_id'),
  }, 'candidate_pay'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.candidacyId, recruitingCandidacy, { onDelete: 'cascade' }),
  reference(table.slotId, recruitingRequisitionSlot),
  uniqueIndex('recruiting_offer_open_unique').on(table.organizationId, table.candidacyId)
    .where(sql`${table.state} in ('draft', 'pending_approval', 'approved', 'sent')`),
  index('recruiting_offer_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const recruitingOfferRevision = tenantTable('recruiting_offer_revision', {
  offerId: idColumn('offer_id').notNull(),
  revision: integer('revision').notNull(),
  terms: classified(jsonb('terms').$type<OfferTerms>().notNull(), 'candidate_pay'),
}, (table, { reference }) => [
  reference(table.offerId, recruitingOffer, { onDelete: 'cascade' }),
  unique('recruiting_offer_revision_unique').on(table.organizationId, table.offerId, table.revision),
]);

export const recruitingOfferSettings = tenantTable('recruiting_offer_settings', {
  approval: enumColumn('approval', ['always', 'never']).notNull(),
  version: integer('version').notNull().default(1),
}, table => [unique('recruiting_offer_settings_organization_unique').on(table.organizationId)]);
