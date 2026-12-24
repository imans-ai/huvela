/**
 * Server entry point of the `intranet` area: Spaces and their roles, Publications and Issuers,
 * official announcements with the Read Confirmation and the owner's Follow-up List, the feed,
 * events and the Events Calendar, the library, comments, reactions and polls, moderation and Notice
 * Screens. It imports only `people` and `org`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that each group
 * fills its own part without touching this file. A group with no such part is not listed.
 */
export * from './spaces';
export * from './publications';
export * from './announcements';
export * from './feed';
export * from './events';
export * from './library';
export * from './interactions';
export * from './moderation';
export * from './screens';
export { registerIntranetMerge } from './registration';
