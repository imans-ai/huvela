/**
 * Composition registration of operation group `pools` of the `succession` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/succession.ts`, in the group order.
 */
import { membershipKind, poolKind } from '../../areas/succession';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  for (const kind of [membershipKind, poolKind]) subjectKinds.register(kind, 'succession');
}
