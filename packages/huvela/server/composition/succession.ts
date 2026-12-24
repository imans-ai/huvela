/**
 * Composition registration of the `succession` area: runs every operation group's registration
 * (`./succession/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as plans } from './succession/plans';
import { register as nominations } from './succession/nominations';
import { register as pools } from './succession/pools';
import { register as judgements } from './succession/judgements';
import { register as reviews } from './succession/reviews';

const parts = [
  plans,
  nominations,
  pools,
  judgements,
  reviews,
] as const;

export function register(): void {
  for (const part of parts) part();
}
