/**
 * Composition registration of operation group `alumni` of the `journeys` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/journeys.ts`, in the group order.
 */
import { alumniExpiry, alumniKind, expireMembership, expireRehireNote, rehireExpiry } from '../../areas/journeys';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register(alumniKind, 'journeys');
  registerCapability('huvela.alumni.manage', { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability('huvela.alumni.participate', { owner: 'journeys', self: 'write', manager: 'none', stages: ['former', 'worker'] });
  registerWorkHandler(alumniExpiry, (ctx, work) => expireMembership(ctx, work.payload));
  registerWorkHandler(rehireExpiry, (ctx, work) => expireRehireNote(ctx, work.payload));
}
