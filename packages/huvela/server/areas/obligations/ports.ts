/**
 * Ports the `obligations` area declares (Country Pack ports and registries other areas fill): one
 * re-export line per operation group's `ports.ts`. Country Packs import this file. A group with no
 * such part is not listed.
 */
export * from './definitions/ports';
export * from './filings/ports';
