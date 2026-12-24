/**
 * Tables of the `climate` area, prefixed `climate_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './surveys/schema';
export * from './rounds/schema';
export * from './journeys/schema';
export * from './results/schema';
export * from './comments/schema';
export * from './plans/schema';
