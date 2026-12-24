/**
 * Tables of the `succession` area, prefixed `succession_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './plans/schema';
export * from './nominations/schema';
export * from './pools/schema';
export * from './judgements/schema';
export * from './reviews/schema';
