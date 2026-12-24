/**
 * Composition registration of operation group `files` of the `timeclock` area: its subject kind and
 * the job that journals an external Recorder's file. Run at boot by `server/composition/timeclock.ts`,
 * in the group order.
 */
import { registerFiles } from '../../areas/timeclock';

export function register(): void {
  registerFiles();
}
