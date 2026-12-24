/**
 * The changes part of operation group `requests` of the `time-off` area, re-exported by the group's
 * entry.
 *
 * - Commands: `amendRequest` (other periods; Request Type `time-off.amendment`) and
 *   `requestCancellation` (at once for the worker's own request with no completed Formality,
 *   otherwise Request Type `time-off.cancellation`). Both take `If-Match` on the approved original,
 *   before it starts; a waiting change is withdrawn with `withdrawRequest`.
 * - Read: `requestChanges(ctx, { requestId, lens })`, the original's periods, its changes and
 *   whether a new one may be asked.
 *
 * Hidden: holding only the extra quantity while an amendment waits; cancelling the original's
 * Absences, returning their days and writing the amended ones in the deciding transaction; the
 * route facts, which never name a type whose visibility is dates only.
 */
export { AMENDMENT_TYPE, CANCELLATION_TYPE, amendRequest, requestCancellation } from './changes';
export type { AmendInput, CancellationInput, ChangeResult } from './changes';
export { requestChanges } from './reads';
export type { ChangePeriodView, ChangeView, RequestChangesView } from './reads';
export { amendmentType, cancellationType } from './request-types';
export { registerRequestChanges } from './registration';
export * as changesInputs from './inputs';
