/**
 * Composition registration of operation group `entitlements` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { register as registerPayrollSource } from '../payroll/benefits';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerPayrollSource();
  registerAnalytics();
}
