/**
 * Server entry point of the `pay` area: the durable pay facts: base pay and Pay Schedules, the Pay
 * Element catalogue and classifications, Recurring Pay Elements, Deduction Authorisations, Payees
 * and oppositions, Payment Accounts and Destinations, Tax Profiles and Pay Declarations, Employer
 * Pay Settings and Tax Allocations, Collective Adjustments (ADR 0051). It sits above `people` and
 * below `benefits`, `payroll` and `obligations` (lint); it computes no gross-to-net, tax or net
 * figure (ADR 0050). Nothing but one re-export line per operation group (`./<group>/index.ts`), so
 * that work on one group never touches this file. A group with no such part is not listed.
 */
export * from './base';
export * from './elements';
export * from './recurring';
export * from './authorisations';
export * from './accounts';
export * from './tax';
export * from './employer';
export * from './adjustments';
