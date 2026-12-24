/**
 * Composition registration of the `journeys` area: runs every operation group's registration
 * (`./journeys/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as engine } from './journeys/engine';
import { register as hiring } from './journeys/hiring';
import { register as onboarding } from './journeys/onboarding';
import { register as offboarding } from './journeys/offboarding';
import { register as moves } from './journeys/moves';
import { register as alumni } from './journeys/alumni';

const parts = [
  engine,
  hiring,
  onboarding,
  offboarding,
  moves,
  alumni,
] as const;

export function register(): void {
  for (const part of parts) part();
}
