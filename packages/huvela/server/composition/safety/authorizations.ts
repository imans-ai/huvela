/**
 * Composition registration of operation group `authorizations` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { medicalClearanceForActivity } from '../../areas/occupational-health';
import { authorizationKind } from '../../areas/safety';
import { criticalActivityKind, registerMedicalClearance } from '../../areas/safety/ports';
import { registerCapability } from '../../kernel/access';
import { registerCatalogKind } from '../../kernel/catalog';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  registerCapability('huvela.safety.authorizations_manage', { owner: 'safety', self: 'none', manager: 'none' });
  registerCatalogKind(criticalActivityKind);
  subjectKinds.register(authorizationKind, 'safety');
  registerMedicalClearance(medicalClearanceForActivity);
}
