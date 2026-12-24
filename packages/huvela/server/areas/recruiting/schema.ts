/**
 * Tables of the `recruiting` area, prefixed `recruiting_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './configuration/schema';
export * from './requisitions/schema';
export * from './openings/schema';
export * from './intake/schema';
export * from './messages/schema';
export * from './talent/schema';
export * from './candidacies/schema';
export * from './evaluation/schema';
export * from './offers/schema';
