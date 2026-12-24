/**
 * Client entry point of the `compensation` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './structures';
export * from './reviews';
export * from './variable';
export * from './rewards';
export * from './cost';
export { default as CompensationSettings } from './cost/CompensationSettings.vue';
