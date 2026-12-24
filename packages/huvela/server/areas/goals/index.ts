/**
 * Server entry point of the `goals` area: goal cycles, plans, goals and Key Results, Goal Updates,
 * Indicators, alignment, the closing with Goal Results, rituals and the programme view. It imports
 * only `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './cycles';
export * from './plans';
export * from './updates';
export * from './indicators';
export * from './alignment';
export * from './closing';
export * from './rituals';
export * from './programme';
