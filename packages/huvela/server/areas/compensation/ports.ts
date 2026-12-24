/**
 * Ports the `compensation` area declares (Country Pack ports, the ports the pay, time-off,
 * performance and goals areas implement, registries): one re-export line per operation group's
 * `ports.ts`. Country Packs and other areas' composition files import this file. A group with no
 * such part is not listed.
 */
export * from './structures/ports';
export * from './reviews/ports';
export * from './variable/ports';
export * from './rewards/ports';
export * from './equity/ports';
export * from './cost/ports';
