/**
 * Composition registration of operation group `requests` of the `time-off` area: its subject kind,
 * the Request Type `time-off.request` and its effect, its notification types and the write reach of
 * the self and reporting-line rules; and the Request Types of an amendment and of a cancellation.
 * Run at boot by `server/composition/time-off.ts`, in the group order.
 */
import { registerRequestChanges, registerRequests } from '../../areas/time-off';

export function register(): void {
  registerRequests();
  registerRequestChanges();
}
