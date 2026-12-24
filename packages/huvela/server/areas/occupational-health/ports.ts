/**
 * Ports the `occupational-health` area declares (pack ports, ports other areas implement,
 * registries): one re-export line per operation group's `ports.ts`. Other modules' composition files
 * and the Country Packs import this file. A group with no such part is not listed.
 */
export * from './exams/ports';
export * from './adaptation/ports';
