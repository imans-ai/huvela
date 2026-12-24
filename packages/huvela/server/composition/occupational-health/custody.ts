/**
 * Composition registration of operation group `custody` of the `occupational-health` area: wires
 * its registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/occupational-health.ts`, in the group order.
 */
import { attestationStatus, custodyKind } from '../../areas/occupational-health';
import { registerAccidentAttestation } from '../../areas/safety/ports';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(custodyKind, 'occupational-health');
  registerAccidentAttestation({ attestationStatus });
}
