/**
 * Composition registration of operation group `catalogue` of the `learning` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/learning.ts`, in the group order.
 */
import { instructorKind, itemKind, learningMyRecords, learningTeach, sessionKind, teachingMembers, trainingRecordKind } from '../../areas/learning';
import { registerCapability, registerInvolvementRule } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  for (const kind of [instructorKind, itemKind, sessionKind, trainingRecordKind]) subjectKinds.register(kind, 'learning');
  registerCapability(learningTeach, { owner: 'learning', self: 'none', manager: 'none' });
  registerCapability(learningMyRecords, { owner: 'learning', self: 'write', manager: 'none', release: { self: ['development'] } });
  registerInvolvementRule({ id: 'learning.session_team', subjectKind: sessionKind, capabilities: [learningTeach],
    roles: { instructor: ['development'], technical_responsible: ['development'], programme_owner: ['development'] }, members: teachingMembers,
  });
}
