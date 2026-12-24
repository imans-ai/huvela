/**
 * Client entry point of the `performance` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './templates';
export * from './cycles';
export * from './reviews';
export * from './calibration';
export * from './feedback';
export * from './meetings';
export * from './development';
export { default as PerformanceSettingsPanel } from './PerformanceSettingsPanel.vue';
