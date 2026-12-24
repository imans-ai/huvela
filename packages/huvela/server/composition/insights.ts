/**
 * Composition registration of the `insights` area: runs every operation group's registration
 * (`./insights/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as boards } from './insights/boards';
import { register as explorer } from './insights/explorer';
import { register as deliveries } from './insights/deliveries';
import { register as alerts } from './insights/alerts';
import { register as workforce } from './insights/workforce';
import { register as plans } from './insights/plans';

const parts = [
  boards,
  explorer,
  deliveries,
  alerts,
  workforce,
  plans,
] as const;

export function register(): void {
  for (const part of parts) part();
}
