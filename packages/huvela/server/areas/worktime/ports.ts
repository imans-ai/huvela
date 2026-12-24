/**
 * Ports the `worktime` area declares (Country Pack ports and registries other areas fill): one
 * re-export line per operation group's `ports.ts`. Country Packs import this file. A group with no
 * such part is not listed.
 */
export * from './arrangements/ports';
export * from './rosters/ports';
export * from './results/ports';
export * from './closing/ports';
export * from './registration/ports';
