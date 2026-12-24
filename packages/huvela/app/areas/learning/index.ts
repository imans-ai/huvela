/**
 * Client entry point of the `learning` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './catalogue';
export * from './delivery';
export * from './records';
export * from './certifications';
export * from './compliance';
export * from './paths';
export * from './effectiveness';
export * from './mentoring';
export { useLearningWorklists } from './worklists';
