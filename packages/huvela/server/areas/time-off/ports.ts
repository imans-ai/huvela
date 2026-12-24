/**
 * Ports the `time-off` area declares (Country Pack ports, ports other areas implement, Rule
 * Parameters): one re-export line per operation group's `ports.ts`. Country Packs import this file.
 * A group with no such part is not listed.
 */
export * from './types/ports';
export * from './absences/ports';
export * from './entitlements/ports';
export * from './programming/ports';
export * from './leaves/ports';
export * from './formalities/ports';
