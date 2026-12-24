/**
 * Ports the `people` area declares (Country Pack ports and registries other areas fill): one
 * re-export line per operation group's `ports.ts`. Country Packs import this file. A group with no
 * such part is not listed.
 */
export * from './identity/persons/ports';
export * from './identity/personal-data/ports';
export * from './identity/dependants/ports';
export * from './identity/protected/ports';
export * from './relationships/core/ports';
export * from './movements/engine/ports';
export * from './movements/history/ports';
export * from './management/ports';
export * from './directory/ports';
export * from './requirements/documents/ports';
export * from './requirements/completeness/ports';
export * from './spine/ports';
