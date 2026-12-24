/**
 * Composition registration of operation group `opportunities` of the `career` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { activateParticipation, expressionKind, expressionRetention, hostMembers, opportunityHost, opportunityKind, opportunityRelease, opportunitySelectionNotice, participationHistory, participationKind, participationRetention, participationReturnWork, requestParticipationReturn } from '../../areas/career';
import { movementApplied, registerHistoryContributor } from '../../areas/people';
import { registerCapability, registerInvolvementRule } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { subjectKinds } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { registerItemClock } from '../../kernel/privacy';
import { registerWorkHandler } from '../../kernel/scheduler';

const history = { id: 'career.participation', entries: participationHistory };

export function register(): void {
  for (const kind of [opportunityKind, expressionKind, participationKind]) subjectKinds.register(kind, 'career');
  registerCapability(opportunityHost, { owner: 'career', self: 'none', manager: 'none' });
  registerCapability('huvela.career.discover', { owner: 'career', self: 'none', manager: 'none' });
  registerInvolvementRule({ id: 'career.opportunity_host', subjectKind: expressionKind, capabilities: [opportunityHost], roles: { opportunity_host: ['development'] }, members: hostMembers });
  registerRequestType(opportunityRelease);
  registerNotificationType(opportunitySelectionNotice);
  registerItemClock(expressionRetention);
  registerItemClock(participationRetention);
  registerWorkHandler(participationReturnWork, (ctx, { payload }) => requestParticipationReturn(ctx, payload));
  registerHistoryContributor(history);
  subscribe(movementApplied, { name: 'career.participationMovement', async handle(ctx, event) {
    if (event.data.originArea === 'career') await activateParticipation(ctx, { movementId: event.data.movementId });
  } });
}
