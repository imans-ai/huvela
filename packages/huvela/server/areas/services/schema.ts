/**
 * Tables of the `services` area, prefixed `services_`: one re-export line per operation group's
 * `schema.ts`. Re-exported by `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './offer/schema';
export * from './requests/schema';
export * from './desk/schema';
export * from './knowledge/schema';
export * from './appointments/schema';
