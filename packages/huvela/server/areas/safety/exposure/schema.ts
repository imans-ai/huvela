import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';
import { safetyTechnicalDocument } from '../programmes/schema';
import type { Placement } from './domain/exposure';
import type { Decision, Hazard, Proposal, ReviewState, Trigger } from './model';

const version = () => integer('version').notNull().default(1);
const relationship = () => ({
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const safetyEnvironment = tenantTable('safety_environment', {
  establishmentId: idColumn('establishment_id').notNull(),
  externalPartyId: idColumn('external_party_id'),
  name: text('name').notNull(),
  description: text('description').notNull(),
  from: localDateColumn('valid_from').notNull(),
  to: localDateColumn('valid_to'),
  version: version(),
});

export const safetyGroup = tenantTable('safety_exposure_group', {
  establishmentId: idColumn('establishment_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  version: version(),
}, t => [unique('safety_exposure_group_code_unique').on(t.organizationId, t.establishmentId, t.code)]);

export const safetyGroupVersion = tenantTable('safety_exposure_group_version', {
  groupId: idColumn('group_id').notNull(),
  activities: text('activities').notNull(),
  environmentIds: jsonb('environment_ids').$type<Id[]>().notNull(),
  hazards: jsonb('hazards').$type<Hazard[]>().notNull(),
  socialSecurity: jsonb('social_security').$type<import('./ports').SocialSecurityConclusion>(),
  technicalDocumentId: idColumn('technical_document_id').notNull(),
}, (t, { reference }) => [reference(t.groupId, safetyGroup), reference(t.technicalDocumentId, safetyTechnicalDocument)]);

export const safetyGroupRevision = timelineTable('safety_group_revision', {
  groupVersionId: idColumn('group_version_id').notNull(),
  riskChange: boolean('risk_change'),
  affected: classified(jsonb('affected').$type<Id[]>().notNull(), 'employment'),
  excluded: classified(jsonb('excluded').$type<Id[]>().notNull(), 'employment'),
}, (t, { reference }) => [reference(t.subjectId, safetyGroup), reference(t.groupVersionId, safetyGroupVersion)]);

export const safetyMappingRule = tenantTable('safety_mapping_rule', {
  groupId: idColumn('group_id').notNull(),
  ruleId: idColumn('rule_id').notNull(),
  criteria: jsonb('criteria').$type<Placement<Id>>().notNull(),
  priority: integer('priority').notNull(),
  enabled: boolean('enabled').notNull(),
  version: version(),
}, (t, { reference }) => [reference(t.groupId, safetyGroup), unique('safety_mapping_rule_version_unique').on(t.organizationId, t.ruleId, t.version)]);

export const safetyReview = tenantTable('safety_exposure_review', {
  ...relationship(),
  trigger: text('trigger').$type<Trigger>().notNull(),
  triggerId: idColumn('trigger_id').notNull(),
  effectiveOn: localDateColumn('effective_on').notNull(),
  dueOn: localDateColumn('due_on').notNull(),
  state: text('state').$type<ReviewState>().notNull(),
  current: classified(jsonb('current_assignments').$type<Id[]>().notNull(), 'employment'),
  proposals: classified(jsonb('proposals').$type<Proposal[]>().notNull(), 'employment'),
  hazardDifference: classified(jsonb('hazard_difference').$type<{ added: string[]; removed: string[] }>().notNull(), 'employment'),
  decisions: classified(jsonb('decisions').$type<Decision[]>(), 'employment'),
  decidedBy: classified(text('decided_by'), 'directory'),
  version: version(),
}, t => [unique('safety_exposure_review_trigger_unique').on(t.organizationId, t.trigger, t.triggerId, t.relationshipId)]);

export const safetyAssignmentSlot = tenantTable('safety_assignment_slot', {
  ...relationship(),
  groupId: idColumn('group_id').notNull(),
  version: version(),
}, (t, { reference }) => [reference(t.groupId, safetyGroup), unique('safety_assignment_slot_group_unique').on(t.organizationId, t.relationshipId, t.groupId)]);

export const safetyAssignment = timelineTable('safety_exposure_assignment', {
  groupVersionId: classified(idColumn('group_version_id'), 'employment'),
  activities: classified(text('activities'), 'employment'),
  reviewId: classified(idColumn('review_id'), 'employment'),
  ruleId: classified(idColumn('rule_id'), 'employment'),
  ruleVersion: classified(integer('rule_version'), 'employment'),
}, (t, { reference }) => [reference(t.subjectId, safetyAssignmentSlot), reference(t.groupVersionId, safetyGroupVersion), reference(t.reviewId, safetyReview)]);

export const safetyExclusion = tenantTable('safety_exposure_exclusion', {
  ...relationship(),
  groupId: classified(idColumn('group_id').notNull(), 'employment'),
  from: localDateColumn('valid_from').notNull(),
  to: localDateColumn('valid_to'),
  basis: classified(text('basis').$type<'occupational_health_instruction' | 'other'>().notNull(), 'employment'),
}, (t, { reference }) => [reference(t.groupId, safetyGroup)]);

export const safetyEstablishmentProfile = timelineTable('safety_establishment_profile', {
  riskGrade: integer('risk_grade'),
  riskDatasetVersion: text('risk_dataset_version'),
  exemptionDocumentId: idColumn('exemption_document_id'),
  exemptionUntil: localDateColumn('exemption_until'),
  representative: classified(text('representative'), 'employment'),
});
