/**
 * Tables of operation group `identity/dependants` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_dependant`: one row per Dependant of a Person: name, birth date, relation (a code of
 *   the serving pack's relations), an optional Identifier and an optional link to a Person. Class
 *   `personal_identity`. Never a Person: it is not searched, deduplicated, merged or listed in the
 *   Directory. A row an employee proposed waits in `proposed` until a holder of the class decides
 *   its Approval Case.
 * - `people_dependant_designation`: a Dependant Designation, in one shape for every purpose:
 *   purpose (registered by the area that owns it), scope (a Legal Entity, or one relationship and
 *   its Legal Entity), validity, state, the purpose's own fields (`data`) and the evidence
 *   Documents. Area-specific data (a plan enrolment) stays in the owning area and refers to it.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';
import { peoplePerson } from '../persons/schema';

const column = (name: string) => sql.identifier(name);

/**
 * Where a proposed record stands. `proposed` and `returned` wait for the person or a decider;
 * `active` is in force; `rejected` and `withdrawn` were never applied.
 */
export const PROPOSAL_STATES = ['proposed', 'returned', 'active', 'rejected', 'withdrawn'] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

/** A Designation is about one Legal Entity, or one Employment Relationship (and so its Legal Entity). */
export const DESIGNATION_SCOPES = ['legal_entity', 'relationship'] as const;
export type DesignationScope = (typeof DESIGNATION_SCOPES)[number];

/** A Designation's state; `cancelled` ends one recorded by mistake (its validity is kept for the trail). */
export const DESIGNATION_STATES = ['proposed', 'returned', 'active', 'rejected', 'withdrawn', 'cancelled'] as const;
export type DesignationState = (typeof DESIGNATION_STATES)[number];

export const peopleDependant = tenantTable('people_dependant', {
  personId: idColumn('person_id').notNull(),
  ...classified({
    name: text('name').notNull(),
    birthDate: localDateColumn('birth_date'),
    /** A code of the serving pack's relations (`child`, `spouse_or_partner`). */
    relation: text('relation').notNull(),
    identifierScheme: text('identifier_scheme'),
    /** ISO 3166-1 alpha-2. */
    identifierCountry: text('identifier_country'),
    /** Normalised by the scheme of the issuing country's pack. */
    identifierValue: text('identifier_value'),
    /** The Dependant is also a Person the Organization holds (a spouse who works here). */
    linkedPersonId: idColumn('linked_person_id'),
  }, 'personal_identity'),
  /** The pack whose relations `relation` comes from. */
  pack: text('pack').notNull(),
  state: enumColumn('state', PROPOSAL_STATES).notNull(),
  /** The Person who proposed it, when the person themself did. */
  proposedBy: idColumn('proposed_by'),
  approvalCaseId: idColumn('approval_case_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_dependant_identifier_check', sql`(${column('identifier_value')} is null) = (${column('identifier_scheme')} is null)`),
  index('people_dependant_person_idx').on(table.organizationId, table.personId),
  index('people_dependant_identifier_idx').on(table.organizationId, table.identifierScheme, table.identifierCountry, table.identifierValue),
]);

export const peopleDependantDesignation = tenantTable('people_dependant_designation', {
  dependantId: idColumn('dependant_id').notNull(),
  /** The Person the Dependant belongs to: the subject of access. */
  personId: idColumn('person_id').notNull(),
  /** The registered purpose's key (`<module>.<name>`). */
  purpose: text('purpose').notNull(),
  scope: enumColumn('scope', DESIGNATION_SCOPES).notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  validFrom: localDateColumn('valid_from').notNull(),
  /** The last day it is in force; `null`: no end. */
  validTo: localDateColumn('valid_to'),
  state: enumColumn('state', DESIGNATION_STATES).notNull(),
  /** The fields the purpose requires, by field code. */
  data: classified(jsonb('data').$type<Readonly<Record<string, string>>>().notNull().default({}), 'personal_identity'),
  /** Documents of the documents kernel that support it. */
  evidence: jsonb('evidence').$type<readonly Id[]>().notNull().default([]),
  /** The day the purpose's evidence is due next; `null` when none is owed. */
  evidenceDueOn: localDateColumn('evidence_due_on'),
  proposedBy: idColumn('proposed_by'),
  approvalCaseId: idColumn('approval_case_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.dependantId, peopleDependant),
  reference(table.personId, peoplePerson),
  check('people_dependant_designation_validity_check', sql`${column('valid_to')} is null or ${column('valid_to')} >= ${column('valid_from')}`),
  check('people_dependant_designation_scope_relationship_check', sql`(${column('scope')} = 'relationship') = (${column('relationship_id')} is not null)`),
  index('people_dependant_designation_dependant_idx').on(table.organizationId, table.dependantId),
  index('people_dependant_designation_purpose_idx').on(table.organizationId, table.purpose, table.state),
]);
