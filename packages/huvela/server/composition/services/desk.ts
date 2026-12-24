/**
 * Composition registration of operation group `desk` of the `services` area: the subject kind of a
 * Desk. Run at boot by `server/composition/services.ts`, in the group order.
 */
import { registerDesk } from '../../areas/services';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerDesk();
  registerAnalytics();
}
