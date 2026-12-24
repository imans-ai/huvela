/**
 * Tables of the `learning` area, prefixed `learning_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './catalogue/schema';
export * from './delivery/schema';
export * from './records/schema';
export * from './certifications/schema';
export * from './compliance/schema';
export * from './paths/schema';
export * from './effectiveness/schema';
export * from './mentoring/schema';
