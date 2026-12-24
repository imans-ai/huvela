/**
 * Composition registration of the `assets` area: runs every operation group's registration
 * (`./assets/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as equipment } from './assets/equipment';
import { register as workAccess } from './assets/work-access';

const parts = [
  equipment,
  workAccess,
] as const;

export function register(): void {
  for (const part of parts) part();
}
