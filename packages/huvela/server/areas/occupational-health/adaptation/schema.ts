/**
 * Tables of operation group `adaptation` of the `occupational-health` area, in the `huvela` schema
 * (ADR 0013), prefixed `ohealth_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';

const health = 'health_occupational';
const operational = 'employment';
const anchors = () => ({ relationshipId: idColumn('relationship_id').notNull(), personId: idColumn('person_id').notNull(), legalEntityId: idColumn('legal_entity_id').notNull() });
export const restrictionTypes = ['lifting_limit', 'no_work_at_height', 'no_night_work', 'no_driving', 'posture', 'reduced_hours', 'other'] as const;
export const planOrigins = ['fitness', 'return', 'accident', 'worker_request', 'protected_condition'] as const;
export const planStates = ['open', 'agreed', 'monitoring', 'closed'] as const;
export const measureTypes = ['task', 'equipment', 'schedule', 'place', 'temporary_reassignment'] as const;
export const measureStates = ['proposed', 'agreed', 'in_place', 'ineffective', 'declined', 'ended'] as const;

export const workRestriction = tenantTable('ohealth_work_restriction', {
  ...anchors(),
  type: classified(enumColumn('type', restrictionTypes).notNull(), operational),
  value: classified(text('value'), operational),
  activityIds: classified(jsonb('activity_ids').$type<readonly Id[]>().notNull(), operational),
  hazardCodes: classified(jsonb('hazard_codes').$type<readonly string[]>().notNull(), health),
  from: classified(localDateColumn('valid_from').notNull(), operational),
  until: classified(localDateColumn('valid_until'), operational),
  reviewOn: classified(localDateColumn('review_on'), operational),
  permanent: classified(boolean('permanent').notNull(), operational),
  issuedBy: classified(text('issued_by').notNull(), health),
  determinationId: classified(idColumn('determination_id'), health),
  version: integer('version').notNull().default(1),
});

export const adaptationPlan = tenantTable('ohealth_adaptation_plan', {
  ...anchors(),
  origin: classified(enumColumn('origin', planOrigins).notNull(), health),
  state: classified(enumColumn('state', planStates).notNull(), health),
  absenceId: classified(idColumn('absence_id'), health),
  restrictionIds: classified(jsonb('restriction_ids').$type<readonly Id[]>().notNull(), health),
  from: classified(localDateColumn('valid_from').notNull(), health),
  followUpOn: classified(localDateColumn('follow_up_on'), health),
  workerStatement: classified(text('worker_statement'), health),
  compatibleWork: classified(boolean('compatible_work').notNull().default(false), health),
  acknowledged: classified(boolean('acknowledged').notNull().default(false), health),
  closingReason: classified(enumColumn('closing_reason', ['completed', 'reassigned', 'cancelled'] as const), health),
  version: integer('version').notNull().default(1),
});

export const accommodation = tenantTable('ohealth_accommodation', {
  ...anchors(),
  planId: idColumn('plan_id').notNull(),
  ownerPersonId: classified(idColumn('owner_person_id').notNull(), operational),
  type: classified(enumColumn('type', measureTypes).notNull(), operational),
  state: classified(enumColumn('state', measureStates).notNull(), operational),
  dueOn: classified(localDateColumn('due_on').notNull(), operational),
  evidenceId: classified(idColumn('evidence_id'), health),
  movementId: classified(idColumn('movement_id'), health),
  checkOn: classified(localDateColumn('check_on'), health),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.planId, adaptationPlan)]);

export const adaptationReview = tenantTable('ohealth_adaptation_review', {
  ...anchors(),
  restrictionId: classified(idColumn('restriction_id'), health),
  accommodationId: classified(idColumn('accommodation_id'), health),
  statement: classified(text('statement').notNull(), health),
  requestedOn: classified(localDateColumn('requested_on').notNull(), health),
  answer: classified(enumColumn('answer', ['upheld', 'reconsider', 'exam_requested'] as const), health),
  answeredOn: classified(localDateColumn('answered_on'), health),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.restrictionId, workRestriction), reference(t.accommodationId, accommodation)]);

export const expectedReturn = tenantTable('ohealth_expected_return', {
  ...anchors(),
  absenceId: classified(idColumn('absence_id').notNull(), health),
  dueOn: classified(localDateColumn('due_on').notNull(), health),
  examRequired: classified(boolean('exam_required').notNull(), health),
}, t => [unique('ohealth_expected_return_absence_unique').on(t.organizationId, t.absenceId)]);
