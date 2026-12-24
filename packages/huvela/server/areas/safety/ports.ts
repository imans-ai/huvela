/**
 * Ports the `safety` area declares (pack ports, ports other areas implement, registries): one
 * re-export line per operation group's `ports.ts`. Other modules' composition files and the Country
 * Packs import this file. A group with no such part is not listed.
 */
export * from './exposure/ports';
export * from './requirements/ports';
export * from './authorizations/ports';
export * from './equipment/ports';
export * from './occurrences/ports';
export * from './committee/ports';
export * from './programmes/ports';
export * from './psychosocial/ports';
