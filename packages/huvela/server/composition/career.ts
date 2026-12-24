/**
 * Composition registration of the `career` area: runs every operation group's registration
 * (`./career/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerCareerMerge } from '../areas/career';
import { register as profile } from './career/profile';
import { register as possibilities } from './career/possibilities';
import { register as opportunities } from './career/opportunities';
import { register as eligibility } from './career/eligibility';
import { register as promotions } from './career/promotions';
import { register as conversations } from './career/conversations';

const parts = [
  profile,
  possibilities,
  opportunities,
  eligibility,
  promotions,
  conversations,
] as const;

export function register(): void {
  registerCareerMerge();
  for (const part of parts) part();
}
