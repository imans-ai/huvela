import { registerPeriods } from '../kernel/periods';

/**
 * Composition registration of the `periods` kernel module: its subject kinds, and the observer
 * of Timeline writes that records Period Impacts. Run once at boot by the composition root.
 */
export function register(): void {
  registerPeriods();
}
