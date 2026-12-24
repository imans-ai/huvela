/**
 * Tables of operation group `accounts` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_account`: a Payment Account of a Person: the scheme the pack serving the Legal Entity
 *   types (Brazil: a bank account or a Pix key), its details, the masked label every screen shows,
 *   that the requester confirmed the worker holds it, and its verification. `payroll_financial`.
 * - `pay_destination`: the Timeline of a relationship's Payment Destination: the account its pay
 *   goes to from a date, each row written by a decided request (no Movement origin).
 * - `pay_account_request`: a request to pay a relationship into an account from a date, by the
 *   worker or by HR on their behalf, decided through the Request Type `pay.account_change` by
 *   someone who is neither: its state, the Approval Case, the decider's verification note.
 */
import { boolean, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { REQUEST_STATES, VERIFICATION_STATES } from './domain/accounts';

export const payAccount = tenantTable('pay_account', {
  personId: idColumn('person_id').notNull(),
  /** The Legal Entity whose pack typed the details. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  packCode: text('pack_code'),
  ...classified({
    scheme: text('scheme').notNull(),
    masked: text('masked').notNull(),
  }, 'payroll_financial'),
  details: classified(jsonb('details').$type<Readonly<Record<string, string>>>().notNull().default({}), 'payroll_restricted'),
  holderConfirmed: boolean('holder_confirmed').notNull().default(false),
  verification: enumColumn('verification', VERIFICATION_STATES).notNull(),
}, table => [
  index('pay_account_person_idx').on(table.organizationId, table.personId),
]);

export const payDestination = timelineTable('pay_destination', {
  accountId: classified(idColumn('account_id').notNull(), 'payroll_financial'),
}, (table, { reference }) => [
  reference(table.accountId, payAccount),
]);

export const payAccountRequest = tenantTable('pay_account_request', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  accountId: idColumn('account_id').notNull(),
  state: enumColumn('state', REQUEST_STATES).notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  requestedBy: text('requested_by').notNull(),
  /** The Person who asked, when linked: the worker, or the HR member asking on their behalf. */
  requesterPersonId: idColumn('requester_person_id'),
  onBehalf: boolean('on_behalf').notNull().default(false),
  ...classified({
    note: text('note'),
    verificationNote: text('verification_note'),
  }, 'payroll_financial'),
  approvalCaseId: idColumn('approval_case_id'),
  decidedBy: text('decided_by'),
  decidedAt: instantColumn('decided_at'),
  /** The destination row the approval wrote. */
  destinationRowId: idColumn('destination_row_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.accountId, payAccount),
  index('pay_account_request_relationship_idx').on(table.organizationId, table.relationshipId),
  index('pay_account_request_state_idx').on(table.organizationId, table.state),
]);
