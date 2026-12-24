/**
 * Ports the `assets` area declares (the Work Access provisioning port, registries): one re-export
 * line per operation group's `ports.ts`. Other modules' composition files import this file. A group
 * with no such part is not listed.
 */
export * from './equipment/ports';
export * from './work-access/ports';
