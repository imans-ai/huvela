/**
 * Client entry point of the `people` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. The frames (`./frames`) are the one other line: the registries
 * through which groups and other areas contribute to the area's shared pages. A group with no such
 * part is not listed.
 */
export * from './frames';
export * from './identity/persons';
export * from './identity/personal-data';
export * from './identity/dependants';
export * from './identity/protected';
export * from './identity/lifecycle';
export * from './relationships/core';
export * from './relationships/placement';
export * from './relationships/chains';
export * from './relationships/external';
export * from './relationships/positions';
export * from './movements/engine';
export * from './movements/history';
export * from './movements/batches';
export * from './movements/reorganizations';
export * from './management';
export * from './directory';
export { headcountOf as chartHeadcountOf } from './directory';
export { headcountOf } from './relationships/core';
export * from './requirements/documents';
export * from './requirements/completeness';
