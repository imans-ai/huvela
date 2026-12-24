/**
 * Client entry point of the `time-off` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './types';
export * from './absences';
export * from './entitlements';
export * from './requests';
export * from './programming';
export * from './leaves';
export * from './formalities';
export { default as TimeOffSettings } from './TimeOffSettings.vue';
