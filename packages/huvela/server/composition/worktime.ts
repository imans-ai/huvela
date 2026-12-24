/**
 * Composition registration of the `worktime` area: runs every operation group's registration
 * (`./worktime/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as arrangements } from './worktime/arrangements';
import { register as rosters } from './worktime/rosters';
import { register as treatment } from './worktime/treatment';
import { register as results } from './worktime/results';
import { register as bank } from './worktime/bank';
import { register as closing } from './worktime/closing';
import { register as handoff } from './worktime/handoff';
import { register as registration } from './worktime/registration';

const parts = [
  arrangements,
  rosters,
  treatment,
  results,
  bank,
  closing,
  handoff,
  registration,
] as const;

export function register(): void {
  for (const part of parts) part();
}
