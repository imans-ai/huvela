/**
 * Client entry point of the `recruiting` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './configuration';
export * from './requisitions';
export * from './openings';
export * from './intake';
export * from './talent';
export * from './candidacies';
export * from './evaluation';
export * from './offers';
export * from './insights';
