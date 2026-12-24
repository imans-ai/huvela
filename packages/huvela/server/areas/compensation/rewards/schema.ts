/**
 * Tables of operation group `rewards` of the `compensation` area, in the `huvela` schema (ADR
 * 0013), prefixed `compensation_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { ChoiceLine, ProgramTerms } from './domain/choice';

export const windowKinds = ['annual', 'new_hire', 'life_event'] as const;
export const lifeKinds = ['partnership', 'birth_or_adoption', 'loss_of_dependant', 'relocation', 'hours_or_regime', 'grade_change'] as const;

export const benefitProgram = tenantTable('compensation_benefit_program', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  name: text('name').notNull(),
  draft: jsonb('draft').$type<ProgramTerms>().notNull(),
  version: integer('version').notNull().default(1),
});

export const benefitProgramVersion = tenantTable('compensation_benefit_program_version', {
  programId: idColumn('program_id').notNull(),
  revision: integer('revision').notNull(),
  terms: jsonb('terms').$type<ProgramTerms>().notNull(),
  packRelease: text('pack_release').notNull(),
}, (t, { reference }) => [reference(t.programId, benefitProgram), unique('compensation_benefit_version_revision_unique').on(t.organizationId, t.programId, t.revision)]);

const anchors = () => ({
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const lifeEvent = tenantTable('compensation_life_event', {
  ...anchors(),
  details: classified(jsonb('details').$type<{ kind: typeof lifeKinds[number]; occurredOn: string; evidenceId: string }>().notNull(), 'personal_identity'),
  state: enumColumn('state', ['declared', 'confirmed']).notNull().default('declared'),
  version: integer('version').notNull().default(1),
});

export const choiceWindow = tenantTable('compensation_choice_window', {
  programVersionId: idColumn('program_version_id').notNull(),
  kind: enumColumn('kind', windowKinds).notNull(),
  lifeEventId: idColumn('life_event_id'),
  opensAt: instantColumn('opens_at').notNull(),
  closesAt: instantColumn('closes_at').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  categories: jsonb('categories').$type<string[]>(),
}, (t, { reference }) => [reference(t.programVersionId, benefitProgramVersion), reference(t.lifeEventId, lifeEvent), unique('compensation_life_event_window_unique').on(t.organizationId, t.lifeEventId)]);

export const benefitElection = tenantTable('compensation_benefit_election', {
  ...anchors(),
  windowId: idColumn('window_id').notNull(),
  details: classified(jsonb('details').$type<{
    state: 'invited' | 'draft' | 'enrolled' | 'rejected' | 'action_required';
    lines: ChoiceLine[];
    defaulted?: boolean;
    reason?: string;
    references?: string[];
    packRelease?: string;
  }>().notNull(), 'compensation'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.windowId, choiceWindow), unique('compensation_election_membership_unique').on(t.organizationId, t.windowId, t.relationshipId)]);

export const rewardStatement = tenantTable('compensation_reward_statement', {
  ...anchors(),
  on: localDateColumn('on').notNull(),
  documentId: classified(idColumn('document_id').notNull(), 'compensation'),
});
