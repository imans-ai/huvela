/**
 * Server entry point of the `obligations` area: the register of legal and contractual obligations:
 * Obligation Definitions and Obligations with their attempts and evidence, Filing Requirements with
 * immutable revisions, dispatches, Authority Responses and impacts, External Filing Records and who
 * files (ADR 0053). It is the highest of the four payroll areas (lint); nothing is transmitted to an
 * authority in the first release. Nothing but one re-export line per operation group
 * (`./<group>/index.ts`), so that work on one group never touches this file. A group with no such
 * part is not listed.
 */
export * from './register';
export * from './definitions';
export * from './filings';
export * from './responses';
