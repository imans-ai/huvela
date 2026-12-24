/**
 * Tables of the `intranet` area, prefixed `intranet_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './spaces/schema';
export * from './publications/schema';
export * from './announcements/schema';
export * from './feed/schema';
export * from './events/schema';
export * from './library/schema';
export * from './interactions/schema';
export * from './moderation/schema';
export * from './screens/schema';
