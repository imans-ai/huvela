/**
 * Server entry point of the `time-off` area (ADR 0030 to ADR 0032, ADR 0034): every kind of time
 * away. Absence Types, Absences with their segments and the Absence Timeline, lots and the ledger,
 * requests, programming, leaves and Formalities. Entry point `timeOff`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './types';
export * from './absences';
export * from './entitlements';
export * from './requests';
export * from './programming';
export type { LotView } from './entitlements';
export type { LotView as ProgrammingLotView } from './programming';
export * from './leaves';
export * from './formalities';
