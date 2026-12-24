/**
 * Composition registration of operation group `profile` of the `career` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { profileKind } from '../../areas/career';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(profileKind, 'career');
  registerCapability('huvela.career.self', { owner: 'career', self: 'write', manager: 'none', release: { self: ['development'] } });
  registerCapability('huvela.career.team', { owner: 'career', self: 'none', manager: 'write', release: { manager: ['development'] } });
  registerCapability('huvela.career.view', { owner: 'career', self: 'none', manager: 'none' });
  registerCapability('huvela.career.manage', { owner: 'career', self: 'none', manager: 'none' });
}
