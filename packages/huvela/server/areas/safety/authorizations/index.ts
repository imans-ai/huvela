/**
 * Operation group `authorizations` of the `safety` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/safety/index.ts`), which lists one line per
 * group.
 */
export { attestTraining, authorizationKind, authorizations, clearance, draftAuthorization, holdAuthorization, issueAuthorization, revokeAuthorization, saveAuthorityNotice, saveCriticalActivity, teamAuthorizations } from './operations';
export { editAuthorizations } from './editor';
