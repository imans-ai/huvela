/**
 * Composition registration of operation group `results` of the `climate` area: its notification
 * types, the share-date check and the reaction to a Round's Release (its Drop Signals). Run at boot
 * by `server/composition/climate.ts`, in the group order.
 */
import { registerResults } from '../../areas/climate';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerResults();
  registerAnalytics();
}
