/**
 * Tables of the `rules` kernel module, in the `huvela` schema (ADR 0005, ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `company_policy`: one Company Policy per Legal Entity and Rule Parameter. It carries no value:
 *   its values are the Timeline below. `legal_entity_id` is checked through the structure module's
 *   entry point (a cross-module foreign key would reach into its schema).
 * - `company_policy_version`: the Timeline of the policy's value (ADR 0006). A `null` value means
 *   the employer withdrew the policy from that date. A value is text, read back by the parameter's
 *   type (a rate stays an exact decimal).
 *
 * The agreements part:
 * - `collective_agreement`: one instrument with its pack instrument code, parties, inclusive term,
 *   registration reference and source Document; an addendum names its principal, a renewal its
 *   predecessor. Union and employer names are organisations' names, not personal data.
 * - `agreement_scope`: the Legal Entities and Establishments it may apply to, with a declared
 *   category. Legal Entity, Establishment and Document ids are checked through their modules'
 *   entry points (a cross-module foreign key would reach into their schemas).
 * - `agreement_clause` and `agreement_clause_version`: a clause on a Rule Parameter (or on none) and
 *   its versions: the literal text, the typed value or none (narrative), the economic effect. A
 *   version that is no longer a draft is immutable (the migration's trigger).
 * - `applicability_decision`: a Timeline per agreement and target (an Establishment, or one
 *   relationship), proposed by the pack and confirmed by a person. Its evidence may record union
 *   representation, so it is of the protected class.
 * - `individual_agreement`: a Timeline per relationship and Rule Parameter of the value agreed in
 *   writing, with the Acceptance that carries it.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { timelineTable } from '../timeline';
import {
  APPLICABILITY_OUTCOMES, CLAUSE_VERSION_STATES, DECISION_STATES, DECISION_TARGETS, DECISION_TRIGGERS, PROPOSAL_OUTCOMES, type PartyRole,
} from './domain/agreements';

export const companyPolicy = tenantTable('company_policy', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The Rule Parameter's key (`worktime.overtime_premium`). */
  parameterKey: text('parameter_key').notNull(),
  /** Raised by every new version, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  unique('company_policy_parameter_unique').on(table.organizationId, table.legalEntityId, table.parameterKey),
  index('company_policy_legal_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const companyPolicyVersion = timelineTable('company_policy_version', {
  /** The value written out in the parameter's wire form (`0.6`, `6`); `null`: no Company Policy from this date. */
  value: text('value'),
  /** What the employer wrote about this version (shown as the origin's reference). */
  note: text('note'),
}, (table, { reference }) => [reference(table.subjectId, companyPolicy)]);

/** One party of an agreement as stored. */
export interface AgreementParty {
  readonly role: PartyRole;
  readonly name: string;
  /** The organisation's registration number (a CNPJ in Brazil), when known. */
  readonly taxId: string | null;
}

export const collectiveAgreement = tenantTable('collective_agreement', {
  /** ISO 3166-1 alpha-2: the Country Pack whose rules validate it. */
  country: text('country').notNull(),
  /** The pack's instrument code (`cct`, `act`, `collective`). */
  instrument: text('instrument').notNull(),
  title: text('title').notNull(),
  /** The registration reference (in Brazil, the Mediador number). */
  registration: text('registration'),
  parties: jsonb('parties').$type<readonly AgreementParty[]>().notNull(),
  /** Inclusive term. */
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
  signedOn: localDateColumn('signed_on'),
  sourceDocumentId: idColumn('source_document_id'),
  /** Set on an addendum: the agreement it alters or completes (checked by the command, in this table). */
  principalId: idColumn('principal_id'),
  /** Set on a renewal: the agreement it follows. */
  predecessorId: idColumn('predecessor_id'),
  /** Raised by every change to the agreement, its scope or its clauses, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  index('collective_agreement_term_idx').on(table.organizationId, table.validFrom),
]);

export const agreementScope = tenantTable('agreement_scope', {
  agreementId: idColumn('agreement_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** `null`: every Establishment of the Legal Entity. */
  establishmentId: idColumn('establishment_id'),
  /** The professional category the agreement declares for this line. */
  category: text('category'),
}, (table, { reference }) => [
  reference(table.agreementId, collectiveAgreement),
  index('agreement_scope_legal_entity_idx').on(table.organizationId, table.legalEntityId),
]);

export const agreementClause = tenantTable('agreement_clause', {
  agreementId: idColumn('agreement_id').notNull(),
  /** As the instrument numbers it (`Cláusula 7ª`). */
  number: text('number').notNull(),
  title: text('title').notNull(),
  /** The Rule Parameter the clause sets, or `null` for a clause on a matter no parameter covers. */
  parameterKey: text('parameter_key'),
}, (table, { reference }) => [
  reference(table.agreementId, collectiveAgreement),
  index('agreement_clause_agreement_idx').on(table.organizationId, table.agreementId),
]);

export const agreementClauseVersion = tenantTable('agreement_clause_version', {
  clauseId: idColumn('clause_id').notNull(),
  revision: integer('revision').notNull(),
  state: enumColumn('state', CLAUSE_VERSION_STATES).notNull(),
  /** The clause's literal text, as signed. */
  text: text('text').notNull(),
  /** The typed value in the parameter's wire form, or `null`: a narrative clause, which forces review. */
  value: text('value'),
  /** Inclusive economic effect; `null` from the agreement's start or to its end. */
  effectFrom: localDateColumn('effect_from'),
  effectTo: localDateColumn('effect_to'),
  note: text('note'),
  createdBy: text('created_by').notNull(),
  approvedAt: instantColumn('approved_at'),
  approvedBy: text('approved_by'),
}, (table, { reference }) => [
  reference(table.clauseId, agreementClause),
  unique('agreement_clause_version_revision_unique').on(table.organizationId, table.clauseId, table.revision),
]);

export const applicabilityDecision = timelineTable('applicability_decision', {
  agreementId: idColumn('agreement_id').notNull(),
  target: enumColumn('target', DECISION_TARGETS).notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The Establishment decided for, or the relationship's Establishment when it was decided. */
  establishmentId: idColumn('establishment_id'),
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  state: classified(enumColumn('state', DECISION_STATES).notNull(), 'employment'),
  outcome: classified(enumColumn('outcome', APPLICABILITY_OUTCOMES).notNull(), 'employment'),
  /** What the Country Pack proposed, kept beside the person's decision. */
  proposed: classified(enumColumn('proposed', PROPOSAL_OUTCOMES).notNull(), 'employment'),
  /** Copy keys of the pack's reasons. */
  reasons: jsonb('reasons').$type<readonly string[]>().notNull(),
  trigger: enumColumn('trigger', DECISION_TRIGGERS).notNull(),
  /** What the person relied on; it may record union representation, so it is protected. */
  evidence: classified(text('evidence'), 'protected'),
  decidedBy: text('decided_by'),
  decidedAt: instantColumn('decided_at'),
  /** The Clause Version whose retroactive approval restated this row. */
  restatedFor: idColumn('restated_for'),
}, (table, { reference }) => [
  reference(table.agreementId, collectiveAgreement),
  index('applicability_decision_agreement_idx').on(table.organizationId, table.agreementId),
  index('applicability_decision_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const individualAgreement = timelineTable('individual_agreement', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  parameterKey: text('parameter_key').notNull(),
  /** The agreed value in the parameter's wire form; `null`: no individual agreement from this date. */
  value: classified(text('value'), 'employment'),
  /** The Acceptance (documents module) that carries the agreed value. */
  acceptanceId: idColumn('acceptance_id'),
  note: classified(text('note'), 'employment'),
}, table => [
  index('individual_agreement_relationship_idx').on(table.organizationId, table.relationshipId),
]);
