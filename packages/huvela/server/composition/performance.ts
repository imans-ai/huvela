/**
 * Composition registration of the `performance` area: runs every operation group's registration
 * (`./performance/<group>.ts`) once at boot, in group order. A group with no such part is not
 * listed.
 */
import { register as templates } from './performance/templates';
import { register as cycles } from './performance/cycles';
import { register as reviews } from './performance/reviews';
import { register as calibration } from './performance/calibration';
import { register as feedback } from './performance/feedback';
import { register as meetings } from './performance/meetings';
import { register as development } from './performance/development';

const parts = [
  templates,
  cycles,
  reviews,
  calibration,
  feedback,
  meetings,
  development,
] as const;

export function register(): void {
  for (const part of parts) part();
}
