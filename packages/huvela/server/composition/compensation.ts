/**
 * Composition registration of the `compensation` area: runs every operation group's registration
 * (`./compensation/<group>.ts`) once at boot, in group order. A group with no such part is not
 * listed.
 */
import { register as structures } from './compensation/structures';
import { register as reviews } from './compensation/reviews';
import { register as variable } from './compensation/variable';
import { register as rewards } from './compensation/rewards';
import { register as equity } from './compensation/equity';
import { register as cost } from './compensation/cost';

const parts = [
  structures,
  reviews,
  variable,
  rewards,
  equity,
  cost,
] as const;

export function register(): void {
  for (const part of parts) part();
}
