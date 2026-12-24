/**
 * Client entry point of the `safety` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './exposure';
export * from './requirements';
export * from './authorizations';
export * from './equipment';
export * from './occurrences';
export * from './actions';
export * from './committee';
export * from './psychosocial';
export { default as HealthSafetySettings } from './HealthSafetySettings.vue';
