/**
 * Client entry point of the `worktime` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './arrangements';
export * from './rosters';
export * from './treatment';
export * from './results';
export * from './bank';
export * from './closing';
export * from './handoff';
export { default as TimeSettings } from './TimeSettings.vue';
