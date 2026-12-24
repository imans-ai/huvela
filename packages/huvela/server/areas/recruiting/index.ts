/**
 * Server entry point of the `recruiting` area: recruiting configuration, requisitions, Openings and
 * Postings, the Intake queue, Messages, the talent pool, Candidacies, interviews and evaluation,
 * offers and the hand-over to hiring, and insights. It imports only `people` and `org`; `journeys`
 * answers its hand-over through a port wired in `server/composition/`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './configuration';
export * from './requisitions';
export * from './openings';
export * from './intake';
export * from './messages';
export * from './talent';
export * from './candidacies';
export * from './evaluation';
export * from './offers';
export * from './insights';
