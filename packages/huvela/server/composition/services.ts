/**
 * Composition registration of the `services` area: runs every operation group's registration
 * (`./services/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerServicesMerge } from '../areas/services';
import { register as offer } from './services/offer';
import { register as requests } from './services/requests';
import { register as desk } from './services/desk';
import { register as knowledge } from './services/knowledge';
import { register as appointments } from './services/appointments';

const parts = [
  offer,
  requests,
  desk,
  knowledge,
  appointments,
] as const;

export function register(): void {
  registerServicesMerge();
  for (const part of parts) part();
}
