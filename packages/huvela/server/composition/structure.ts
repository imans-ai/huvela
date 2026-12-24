/**
 * Composition registration of the `structure` kernel module: the subject kinds of its records, the
 * demo runner's "has a Legal Entity" probe (registered here, never from `server/demo`, so the demo
 * stays out of the production bundle) and the countries of the stored Legal Entities as the
 * countries in use. Run once at boot by the composition root.
 */
import { registerStructure } from '../kernel/structure';

export function register(): void {
  registerStructure();
}
