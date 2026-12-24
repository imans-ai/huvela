/**
 * Client entry point of the `intranet` area. Never imports `server/` (ADR 0010).
 *
 * One re-export line per operation group (`./<group>/index.ts`), so that each group fills its own
 * part without touching this file. A group with no such part is not listed.
 */
export * from './spaces';
export * from './publications';
export * from './announcements';
export * from './feed';
export * from './events';
export * from './library';
export * from './interactions';
export * from './moderation';
export * from './screens';
