/**
 * Tables of the `occupational-health` area, prefixed `ohealth_`: one re-export line per operation
 * group's `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not
 * listed.
 */
export * from './exams/schema';
export * from './fitness/schema';
export * from './adaptation/schema';
export * from './quota/schema';
export * from './custody/schema';
