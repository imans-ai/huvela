/**
 * Client entry point of the `goals` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './cycles';
export * from './plans';
export * from './updates';
export * from './indicators';
export * from './alignment';
export * from './closing';
export * from './rituals';
export { default as GoalSettingsPanel } from './GoalSettingsPanel.vue';
