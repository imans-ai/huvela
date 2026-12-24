/**
 * Server entry point of the `assets` area (scope area 16): equipment and items under a
 * relationship's responsibility, Kits, requests and occurrences, returns, and Work Access as a
 * record (ADR 0083, ADR 0084, ADR 0085). It reads `org` and `people` through their entry points and
 * never imports `journeys`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './equipment';
export * from './work-access';
