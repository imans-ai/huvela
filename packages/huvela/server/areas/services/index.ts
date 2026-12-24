/**
 * Server entry point of the `services` area: the Service registry and Desk Services with their
 * versions, Service Requests with their Protocol Number, messages, service levels, transfers and
 * approvals, Desks and their worklists, the Articles of the knowledge base, and Appointments. It
 * imports only `people` and `org`; other areas reach it through registrations in
 * `server/composition/`.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 */
export * from './offer';
export * from './requests';
export * from './desk';
export * from './knowledge';
export * from './appointments';
export { registerServicesMerge } from './registration';
