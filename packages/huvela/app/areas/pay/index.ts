/**
 * Client entry point of the `pay` area. Never imports `server/` (ADR 0010). One re-export line per
 * operation group (`./<group>/index.ts`), so that each group fills its own part without touching
 * this file. A group with no such part is not listed.
 */
export * from './base';
export * from './elements';
export * from './recurring';
export * from './authorisations';
export * from './accounts';
export * from './adjustments';
