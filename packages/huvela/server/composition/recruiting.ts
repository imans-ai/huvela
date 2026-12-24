/**
 * Composition registration of the `recruiting` area: runs every operation group's registration
 * (`./recruiting/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as configuration } from './recruiting/configuration';
import { register as requisitions } from './recruiting/requisitions';
import { register as openings } from './recruiting/openings';
import { register as intake } from './recruiting/intake';
import { register as talent } from './recruiting/talent';
import { register as candidacies } from './recruiting/candidacies';
import { register as evaluation } from './recruiting/evaluation';
import { register as offers } from './recruiting/offers';
import { register as insights } from './recruiting/insights';

const parts = [
  configuration,
  requisitions,
  openings,
  intake,
  talent,
  candidacies,
  evaluation,
  offers,
  insights,
] as const;

export function register(): void {
  for (const part of parts) part();
}
