/**
 * Composition registration of the `occupational-health` area: runs every operation group's
 * registration (`./occupational-health/<group>.ts`) once at boot, in group order. A group with no
 * such part is not listed.
 */
import { registerOccupationalHealthMerge } from '../areas/occupational-health';
import { register as exams } from './occupational-health/exams';
import { register as fitness } from './occupational-health/fitness';
import { register as adaptation } from './occupational-health/adaptation';
import { register as quota } from './occupational-health/quota';
import { register as custody } from './occupational-health/custody';

const parts = [
  exams,
  fitness,
  adaptation,
  quota,
  custody,
] as const;

export function register(): void {
  registerOccupationalHealthMerge();
  for (const part of parts) part();
}
