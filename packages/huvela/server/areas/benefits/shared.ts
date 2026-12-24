import { HuvelaError } from '../../kernel/errors';
import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import type { RelationshipFacts } from '../../kernel/people-port';

export const CONFIGURE = 'huvela.benefits.configure';
export const VIEW = 'huvela.benefits.view';
export const MANAGE = 'huvela.benefits.manage';
export const SELF = 'huvela.benefits.self';
export const planKind = defineSubjectKind('benefits_plan');
export const exceptionKind = defineSubjectKind('benefits_eligibility_exception');
export const enrolmentKind = defineSubjectKind('benefits_enrolment');
export const transportKind = defineSubjectKind('benefits_transport_declaration');
export const providerFileKind = defineSubjectKind('benefits_provider_file');
export const continuationKind = defineSubjectKind('benefits_continuation_offer');
export const BENEFITS_ANALYST_PROFILE = 'benefits.analyst';

// One-row relation used to apply the ordinary access rules even before a person has any Benefits records.
const subject = pgTable('benefits_subject', { person: uuid('person_id'), relationship: uuid('relationship_id'), legalEntity: uuid('legal_entity_id') });
export const subjectColumns = { person: subject.person, relationship: subject.relationship, legalEntity: subject.legalEntity };
export const subjectRow = (facts: RelationshipFacts) => sql`(values (${facts.personId}::uuid, ${facts.relationshipId}::uuid, ${facts.legalEntityId}::uuid)) as benefits_subject(person_id, relationship_id, legal_entity_id)`;

export function refuse(code: ConstructorParameters<typeof HuvelaError>[0], rule: string): HuvelaError {
  return new HuvelaError(code, { details: { rule: `benefits.${rule}` } });
}

export function requirePermission(ctx: OperationContext, capability: typeof CONFIGURE | typeof VIEW | typeof MANAGE): void {
  if (!ctx.can(capability)) throw refuse('no_permission', 'permission_required');
}
