/**
 * Composition registration of operation group `feedback` of the `performance` area: its subject
 * kinds, `huvela.performance.moderate` as a Grant-only capability, the notification types, the
 * expiry of Feedback Requests, the withdrawn-feedback clock and the Inbox sources of invitations
 * and of reported Feedback (`registerFeedback`). Run at boot by
 * `server/composition/performance.ts`, in the group order.
 */
import { registerFeedback } from '../../areas/performance';

export function register(): void {
  registerFeedback();
}
