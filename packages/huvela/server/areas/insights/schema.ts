/**
 * Tables of the `insights` area, prefixed `insights_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './explorer/schema';
export * from './deliveries/schema';
export * from './alerts/schema';
export * from './plans/schema';
