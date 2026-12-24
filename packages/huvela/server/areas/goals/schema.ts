/**
 * Tables of the `goals` area, prefixed `goals_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './cycles/schema';
export * from './plans/schema';
export * from './updates/schema';
export * from './indicators/schema';
export * from './alignment/schema';
export * from './closing/schema';
export * from './rituals/schema';
