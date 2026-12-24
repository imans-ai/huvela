/**
 * Tables of operation group `recurring` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_recurring_element`: a Recurring Pay Element (ADR 0051): one relationship, one Pay Element,
 *   the channel that changes it (`movement` for contractual earnings, `command` for operational
 *   lines), its origin, the Deduction Authorisation of a deduction and the reference of the
 *   decision a command line executes (`payroll_restricted`: a court order's number, a loan
 *   contract). Never deleted; ended by its terms.
 * - `pay_recurring_terms`: the Timeline of each element's terms (subject: the element): whether it
 *   is active, the Calculation Kind and what is not read at valuation (the amount, the rate of base
 *   pay, the quantity and unit value, or the Rule Parameter a table lookup reads). The line and its
 *   amount are `payroll_financial`. A contractual element's rows have the Movement as origin; an
 *   operational line's rows have none (a Timeline's origin is optional per declaration).
 */
import { boolean, index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { payAuthorisation } from '../authorisations/schema';
import { CALCULATION_KINDS, CHANGE_CHANNELS } from '../elements/domain/elements';
import { payElement } from '../elements/schema';
import { RECURRING_ORIGINS } from './domain/recurring';

export const payRecurringElement = tenantTable('pay_recurring_element', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  elementId: idColumn('element_id').notNull(),
  channel: enumColumn('channel', CHANGE_CHANNELS).notNull(),
  origin: enumColumn('origin', RECURRING_ORIGINS).notNull(),
  authorisationId: idColumn('authorisation_id'),
  decisionRef: classified(text('decision_ref'), 'payroll_restricted'),
  recordedBy: text('recorded_by').notNull(),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.elementId, payElement),
  reference(table.authorisationId, payAuthorisation),
  index('pay_recurring_element_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const payRecurringTerms = timelineTable('pay_recurring_terms', {
  active: boolean('active').notNull(),
  ...classified({
    calculation: enumColumn('calculation', CALCULATION_KINDS).notNull(),
    amount: text('amount'),
    rate: text('rate'),
    quantity: text('quantity'),
    unitValue: text('unit_value'),
    parameter: text('parameter'),
  }, 'payroll_financial'),
}, (table, { reference }) => [
  reference(table.subjectId, payRecurringElement),
]);
