/**
 * Server entry point of the `benefits` area: benefit plans and their versions, eligibility and its
 * exceptions, enrolments and changes, Transport Declarations, Benefit Entitlements, Provider
 * Instructions, files and invoices, and Continuation Offers. It may import `pay`, `people` and
 * `org`; `payroll` and `obligations` read it, never the other way round.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './plans';
export * from './eligibility';
export * from './enrolments';
export * from './transport';
export * from './entitlements';
export * from './providers';
export * from './continuation';
export { specialistInput, specialistOperation } from './specialist';
export { registerBenefitsMerge } from './registration';
