/**
 * Composition registration of operation group `conversations` of the `career` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { careerSelf, conversationKind, conversationMembers } from '../../areas/career';
import { registerInvolvementRule } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(conversationKind, 'career');
  registerInvolvementRule({ id: 'career.conversation_counterpart', subjectKind: conversationKind, capabilities: [careerSelf],
    roles: { counterpart: ['development'] }, members: conversationMembers });
}
