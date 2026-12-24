/**
 * The changes part of operation group `requests` of the `time-off` area, client side, re-exported
 * by the group's client entry. Never imports `server/`.
 *
 * - `RequestChangesPanel`: what the request page embeds under an approved request: change its
 *   dates, cancel it, and the changes asked with their state.
 * - Reads and commands: `useRequestChanges`, `useAmendRequest`, `useRequestCancellation`.
 */
export { default as RequestChangesPanel } from './RequestChangesPanel.vue';
export { default as AmendRequestForm } from './AmendRequestForm.vue';
export { default as CancelRequestForm } from './CancelRequestForm.vue';
export { useAmendRequest, useRequestCancellation, useRequestChanges } from './queries';
export type { AmendBody } from './queries';
export type { ChangeKind, ChangeLens, ChangePeriodView, ChangeResult, ChangeView, RequestChangesView } from './types';
