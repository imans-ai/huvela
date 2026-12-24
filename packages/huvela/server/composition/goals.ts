/**
 * Composition registration of the `goals` area: runs every operation group's registration
 * (`./goals/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as cycles } from './goals/cycles';
import { register as plans } from './goals/plans';
import { register as updates } from './goals/updates';
import { register as indicators } from './goals/indicators';
import { register as alignment } from './goals/alignment';
import { register as programme } from './goals/programme';

const parts = [
  cycles,
  plans,
  updates,
  indicators,
  alignment,
  programme,
] as const;

export function register(): void {
  for (const part of parts) part();
}
