/**
 * Ports the `intranet` area declares (pack ports, ports other areas implement, registries): one
 * re-export line per operation group's `ports.ts`. Other modules' composition files and the Country
 * Packs import this file. A group with no such part is not listed.
 */
export * from './spaces/ports';
export * from './publications/ports';
export * from './announcements/ports';
export * from './feed/ports';
export * from './events/ports';
export * from './library/ports';
export * from './moderation/ports';
