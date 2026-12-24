/**
 * Composition registration of the `timeclock` area: runs every operation group's registration
 * (`./timeclock/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as recorders } from './timeclock/recorders';
import { register as journal } from './timeclock/journal';
import { register as files } from './timeclock/files';
import { register as capture } from './timeclock/capture';

const parts = [
  recorders,
  journal,
  files,
  capture,
] as const;

export function register(): void {
  for (const part of parts) part();
}
