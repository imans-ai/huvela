/**
 * Server entry point of the `org` area: the shape of the Organization over time: Organisational
 * Units, Cost Centres, Jobs and Positions (ADR 0016, ADR 0017). It never refers to a person and
 * never imports `people` (lint).
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './structure';
export * from './positions';
export * from './import-sheets';
