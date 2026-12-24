/**
 * Server entry point of the `climate` area: Surveys and the Question Bank, Survey Rounds with one
 * sealed Release, journey Series (the onboarding and anonymous exit Series), results and
 * their sharing, comment review, and the Action Plans of what a group said, on the `action-plans`
 * kernel. It imports only `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`). A group with no such
 * part is not listed.
 */
export * from './surveys';
export * from './rounds';
export * from './journeys';
export * from './results';
export * from './comments';
export * from './plans';
export { registerClimateMerge } from './registration';
