/**
 * Composition registration of the `safety` area: runs every operation group's registration
 * (`./safety/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerSafetyMerge } from '../areas/safety';
import { register as exposure } from './safety/exposure';
import { register as requirements } from './safety/requirements';
import { register as authorizations } from './safety/authorizations';
import { register as equipment } from './safety/equipment';
import { register as occurrences } from './safety/occurrences';
import { register as actions } from './safety/actions';
import { register as committee } from './safety/committee';
import { register as programmes } from './safety/programmes';
import { register as psychosocial } from './safety/psychosocial';

const parts = [
  exposure,
  requirements,
  authorizations,
  equipment,
  occurrences,
  actions,
  committee,
  programmes,
  psychosocial,
] as const;

export function register(): void {
  registerSafetyMerge();
  for (const part of parts) part();
}
