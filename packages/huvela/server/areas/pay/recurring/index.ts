/**
 * Operation group `recurring` of the `pay` area, server side (ADR 0051): Recurring Pay Elements,
 * and the pay facts other areas read. Re-exported by the area's entry point.
 *
 * - The fact group `pay.recurring` (`recurringGroup`), registered with the `people` area's registry
 *   from the composition root: contractual earnings (`change_channel: movement`), carried by
 *   `hire`, `pay_change` and `job_change` as the whole set after the Movement, `{ elements: [{
 *   elementId, terms }] }`; its `apply` writes one row per element that starts, changes or ends.
 * - Operational lines: `startRecurring`, `changeRecurring`, `endRecurring` (a deduction rests on an
 *   active Deduction Authorisation of the `authorisations` group whose basis fits its origin).
 * - Screens, through the access module: `recurringList` (the page), `recurringOf`, `myRecurring`.
 * - Stable reads (no access projection; the caller decides access for its own subject):
 *   `recurringLines` (lines over a window with dated segments valued by the closed Calculation
 *   Kinds), `payFacts` (base pay and the fixed-pay components, for compensation and the
 *   pack's arrangement check) and
 *   `payrollInputs` (payroll's `pay` Input Source: base pay, recurring lines, destination, tax
 *   facts of a window).
 * - Event `pay.recurring.changed.v1` (and the group's other events, in `events.ts`).
 *
 * Hidden: one Timeline per element, the set comparison of a Movement, the staleness of a Movement
 * based on an older set, valuation on base pay split where base pay changes, the authorisation's
 * days. Nothing here computes a tax, a charge or a net figure (ADR 0050).
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import { type RecurringLine, linesOf } from './lines';

export { RECURRING_GROUP, FUNCTION_BONUS_ELEMENT, recurringElementKind } from './kinds';
export { recurringGroup, readRecurring, validateRecurring } from './fact-group';
export type { RecurringContext, RecurringFact, RecurringFactElement } from './fact-group';
export { changeRecurring, endRecurring, myRecurring, recurringList, recurringOf, startRecurring } from './recurring';
export type { RecurringListInput, RecurringView, StartRecurringInput } from './recurring';
export type { RecurringLine, RecurringSegment } from './lines';
export { myPayRecords, payRecordsOf } from './records';
export type { MyPayRecordsView, PayRecordsView } from './records';
export { payFacts } from './facts';
export type { FixedComponent, PayFactsView } from './facts';
export { payrollInputs } from './payroll-inputs';
export type { PayrollInput } from './payroll-inputs';
export { authorisationChanged, declarationRecorded, destinationChanged, recurringChanged } from './events';
export { registerPayRecurring } from './registration';
export { COMMAND_ORIGINS, RECURRING_ORIGINS, fractionOfBase, shapeTerms, valueTerms } from './domain/recurring';
export type { CommandOrigin, RecurringOrigin, RecurringTerms, Valuation } from './domain/recurring';
export * as payRecurringInputs from './inputs';

/** The Recurring Pay Elements of relationships over a window, with their dated, valued segments. */
export const recurringLines = defineQuery('pay.recurringLines', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, readonly RecurringLine[]>> =>
  linesOf(ctx, input));
