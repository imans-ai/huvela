/**
 * Server entry point of the `career` area: Career Profiles, career possibilities and Career Links,
 * Internal Opportunities and Expressions of Interest, eligibility rules and exceptions, Promotion
 * Conditions and Nominations, and Career Conversations. It may import `learning`, `competencies`,
 * `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './profile';
export * from './possibilities';
export * from './opportunities';
export * from './eligibility';
export * from './promotions';
export * from './conversations';
export { registerCareerMerge } from './registration';
export { teamCareer } from './team';
