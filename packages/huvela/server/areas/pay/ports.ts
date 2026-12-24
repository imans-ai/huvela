/**
 * Ports the `pay` area declares (Country Pack ports and registries other areas fill): one re-export
 * line per operation group's `ports.ts`. Country Packs import this file. A group with no such part
 * is not listed.
 */
export * from './base/ports';
export * from './elements/ports';
export * from './accounts/ports';
export * from './tax/ports';
export * from './adjustments/ports';
