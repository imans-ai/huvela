/**
 * Server entry point of the `payroll` area: the payroll cycle Huvela prepares and governs: Processor
 * Engagements and codes, Payroll Runs and revisions, Input Sources and mapping, entries, Payroll
 * Findings and waivers, Hand-off Packages and dispatch, Result Versions and reconciliation, Pay
 * Statements and questions, Late Inputs (ADR 0050, ADR 0052). It sits above `pay` and `benefits` and
 * below `obligations` (lint); whoever processes the payroll computes it, never this area. Nothing
 * but one re-export line per operation group (`./<group>/index.ts`), so that work on one group
 * never touches this file. A group with no such part is not listed.
 */
export * from './engagements';
export * from './runs';
export * from './inputs';
export * from './findings';
export * from './handoff';
export * from './results';
export * from './statements';
export * from './late-inputs';
