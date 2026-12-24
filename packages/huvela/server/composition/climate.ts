/**
 * Composition registration of the `climate` area: runs every operation group's registration
 * (`./climate/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerClimateMerge } from '../areas/climate';
import { register as surveys } from './climate/surveys';
import { register as rounds } from './climate/rounds';
import { register as journeys } from './climate/journeys';
import { register as results } from './climate/results';
import { register as comments } from './climate/comments';
import { register as plans } from './climate/plans';

const parts = [
  surveys,
  rounds,
  journeys,
  results,
  comments,
  plans,
] as const;

export function register(): void {
  registerClimateMerge();
  for (const part of parts) part();
}
