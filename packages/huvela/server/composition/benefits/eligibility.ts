/**
 * Composition registration of operation group `eligibility` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { exceptionKind } from '../../areas/benefits';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(exceptionKind, 'benefits');
  registerCapability('huvela.benefits.view', { owner: 'benefits', self: 'none', manager: 'none' });
  registerCapability('huvela.benefits.manage', { owner: 'benefits', self: 'none', manager: 'none', needs: { read: 'huvela.benefits.view' } });
  registerCapability('huvela.benefits.self', { owner: 'benefits', self: 'write', manager: 'none', stages: ['worker', 'former'] });
}
