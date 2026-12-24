/**
 * Composition registration of operation group `late-inputs` of the `payroll` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by `server/composition/payroll.ts`,
 * in the group order.
 */
import { lateCorrectionSource, registerInputSource } from '../../areas/payroll';

export function register(): void {
  registerInputSource(lateCorrectionSource);
}
