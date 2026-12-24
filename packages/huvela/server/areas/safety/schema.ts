/**
 * Tables of the `safety` area, prefixed `safety_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './exposure/schema';
export * from './requirements/schema';
export * from './authorizations/schema';
export * from './equipment/schema';
export * from './occurrences/schema';
export * from './actions/schema';
export * from './committee/schema';
export * from './programmes/schema';
export * from './psychosocial/schema';
