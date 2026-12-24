/**
 * Ports the `learning` area declares (pack ports, ports other areas implement, registries): one
 * re-export line per operation group's `ports.ts`. Other modules' composition files and the Country
 * Packs import this file. A group with no such part is not listed.
 */
export * from './catalogue/ports';
export * from './certifications/ports';
export * from './compliance/ports';
export * from './paths/ports';
export * from './mentoring/ports';
