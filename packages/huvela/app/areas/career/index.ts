/**
 * Client entry point of the `career` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './profile';
export * from './possibilities';
export * from './eligibility';
export * from './promotions';
export * from './conversations';
export { useTeamCareer } from './team';
