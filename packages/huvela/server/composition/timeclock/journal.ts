/**
 * Composition registration of operation group `journal` of the `timeclock` area: its subject kind
 * and the capability rules of punching (self only, never through a manager). The event type and the
 * watched stream are declared when the group's module loads. Run at boot by
 * `server/composition/timeclock.ts`, in group order.
 */
import { registerJournal } from '../../areas/timeclock';

export function register(): void {
  registerJournal();
}
