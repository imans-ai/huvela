import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { learningItemVersion, learningSession } from '../catalogue/schema';
import type { RequestDetails } from './model';

export const origins = ['self', 'manager', 'administrator', 'rule', 'requirement', 'path', 'journey', 'development_plan', 'eventual'] as const;
export const targets = ['item', 'path', 'certification'] as const;
const anchors = () => ({
  personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});
const version = () => integer('version').notNull().default(1);

export const learningAssignment = tenantTable('learning_assignment', {
  ...anchors(), version: version(),
  targetKind: enumColumn('target_kind', targets).notNull(), targetId: classified(idColumn('target_id').notNull(), 'development'),
  origin: enumColumn('origin', origins).notNull(), originRef: classified(idColumn('origin_ref').notNull(), 'development'),
  assignedOn: localDateColumn('assigned_on').notNull(), dueOn: localDateColumn('due_on'),
  assignedBy: classified(text('assigned_by'), 'development'), reason: classified(text('reason'), 'development'),
  state: enumColumn('state', ['open', 'fulfilled', 'withdrawn', 'lapsed']).notNull(),
}, t => [uniqueIndex('learning_assignment_open_unique').on(t.organizationId, t.relationshipId, t.targetKind, t.targetId, t.origin, t.originRef).where(sql`state = 'open'`)]);

export const learningRule = tenantTable('learning_rule', {
  version: version(), name: text('name').notNull(), audienceVersionId: idColumn('audience_version_id').notNull(),
  targetKind: enumColumn('target_kind', ['item', 'path']).notNull(), targetId: idColumn('target_id').notNull(),
  effectiveOn: localDateColumn('effective_on').notNull(), dueDays: integer('due_days'), keepInSync: boolean('keep_in_sync').notNull(),
  initialized: boolean('initialized').notNull(),
});

export const learningEnrolment = tenantTable('learning_enrolment', {
  ...anchors(), version: version(),
  itemVersionId: classified(idColumn('item_version_id').notNull(), 'development'), sessionId: classified(idColumn('session_id'), 'development'),
  state: enumColumn('state', ['waitlisted', 'enrolled', 'in_progress', 'completed', 'failed', 'withdrawn', 'cancelled', 'no_show']).notNull(),
  offerUntil: instantColumn('offer_until'), lateCancellation: boolean('late_cancellation').notNull().default(false),
}, (t, { reference }) => [reference(t.itemVersionId, learningItemVersion), reference(t.sessionId, learningSession)]);

export const learningRequest = tenantTable('learning_request', {
  ...anchors(), version: version(),
  details: classified(jsonb('details').$type<RequestDetails>().notNull(), 'development'),
  itemVersionId: classified(idColumn('item_version_id'), 'development'),
  caseId: idColumn('case_id'), enrolmentId: idColumn('enrolment_id'),
  state: enumColumn('state', ['draft', 'pending', 'approved', 'rejected', 'withdrawn', 'cancelled']).notNull(),
}, (t, { reference }) => [reference(t.enrolmentId, learningEnrolment), reference(t.itemVersionId, learningItemVersion)]);

export const learningRequestThreshold = tenantTable('learning_request_threshold', {
  currency: text('currency').notNull(), amount: text('amount').notNull(), version: version(),
}, t => [uniqueIndex('learning_request_threshold_currency_unique').on(t.organizationId, t.currency)]);
