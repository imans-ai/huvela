/**
 * Server entry point of the `compensation` area: job architecture's pay side, ranges and policies,
 * reviews, variable pay, benefit choice, total reward, equity and people cost. It reads `org` and
 * `people` through their entry points and never writes pay except through the Movement engine.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './structures';
export * from './reviews';
export * from './variable';
export * from './rewards';
export * from './equity';
export * from './cost';
