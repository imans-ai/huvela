/**
 * Composition registration of operation group `reviews` of the `succession` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/succession.ts`, in the group order.
 */
import { reviewKind } from '../../areas/succession';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(reviewKind, 'succession');
}
