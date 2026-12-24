/**
 * Server entry point of the `succession` area: Succession Plans, Successor Nominations, Succession
 * Pools, Exit Risk Judgements and Succession Reviews, under the `talent` Data Class with no
 * break-glass and every read logged. It may import `career`, `learning`, `competencies`, `people`
 * and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './plans';
export * from './nominations';
export * from './pools';
export * from './judgements';
export * from './reviews';
export { successionSettings } from './settings';
