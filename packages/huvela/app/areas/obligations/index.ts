/**
 * Client entry point of the `obligations` area. Never imports `server/` (ADR 0010). One re-export
 * line per operation group (`./<group>/index.ts`), so that each group fills its own part without
 * touching this file. A group with no such part is not listed.
 */
export * from './register';
export * from './definitions';
export * from './filings';
