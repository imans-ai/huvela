/**
 * Server entry point of the `safety` area: exposure (Work Environments, Exposure Groups, hazards,
 * assignments, Exposure Reviews), Requirement Rules and the requirement matrix, Critical Activities
 * and Safety Authorizations, protective equipment, occurrences and accident reports, the action
 * register, the committee, safety programmes and the psychosocial assessment. It may import
 * `time-off`, `people` and `org`; it reaches `issuance` and `learning` only from its composition
 * files.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './exposure';
export * from './requirements';
export * from './authorizations';
export * from './equipment';
export * from './occurrences';
export * from './actions';
export * from './committee';
export * from './programmes';
export * from './psychosocial';
export { registerSafetyMerge } from './registration';
