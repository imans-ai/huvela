/**
 * Composition registration of operation group `capture` of the `timeclock` area: its subject kinds.
 * Run at boot by `server/composition/timeclock.ts`, in group order.
 */
import { registerCapture } from '../../areas/timeclock';

export function register(): void {
  registerCapture();
}
