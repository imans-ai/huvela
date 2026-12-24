/**
 * Composition registration of operation group `committee` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { registerProtectionSource } from '../../areas/journeys/ports';
import { committeePopulation, committeeSeatKind, committeeTermKind, protectionFindings } from '../../areas/safety';
import { registerPopulationKind } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { brSafetyCommittee } from '../../packs/br/safety/committee';
import { genericSafetyCommittee } from '../../packs/generic/safety/committee';

export function register(): void {
  subjectKinds.register(committeeSeatKind, 'safety');
  subjectKinds.register(committeeTermKind, 'safety');
  registerPopulationKind(committeePopulation);
  registerPortImplementation(brSafetyCommittee, genericSafetyCommittee);
  registerProtectionSource({ key: 'safety.committee', owner: 'safety', assess: protectionFindings });
}
