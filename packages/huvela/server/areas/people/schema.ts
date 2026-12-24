/**
 * Tables of the `people` area: one re-export line per operation group's `schema.ts`. Re-exported by
 * `server/db/schema/index.ts`. A group with no such part is not listed.
 */
export * from './identity/persons/schema';
export * from './identity/personal-data/schema';
export * from './identity/dependants/schema';
export * from './identity/protected/schema';
export * from './identity/lifecycle/schema';
export * from './relationships/core/schema';
export * from './relationships/placement/schema';
export * from './relationships/external/schema';
export * from './movements/engine/schema';
export * from './movements/batches/schema';
export * from './movements/reorganizations/schema';
export * from './management/schema';
export * from './directory/schema';
export * from './requirements/documents/schema';
export * from './requirements/completeness/schema';
export * from './spine/schema';
