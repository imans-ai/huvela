/**
 * Operation group `work-access` of the `assets` area, client side: Work Access reads and commands,
 * the action form and the list. Re-exported by the area's client entry. Never imports `server/`.
 */
export { useAccessQueue, useMyWorkAccess, useOwnerApprovalsDue, useReviewsDue, useWorkAccessCommands, useWorkAccessOf, useWorkResources } from './queries';
export { APPROVALS, RESOURCE_KINDS, WORK_ACCESS_STATES } from './types';
export type { AccessAction, AccessActionTarget, AccessQueue, Approval, ResourceLevel, ReviewRow, WorkAccessRow, WorkAccessState, WorkResourceRow } from './types';
export { default as AccessActionForm } from './AccessActionForm.vue';
export { default as WorkAccessList } from './WorkAccessList.vue';
export { default as WorkResourceForm } from './WorkResourceForm.vue';
