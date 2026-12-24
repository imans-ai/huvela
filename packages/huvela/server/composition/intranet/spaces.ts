/**
 * Composition registration of operation group `spaces` of the `intranet` area: the subject kind of
 * Spaces. Run at boot by `server/composition/intranet.ts`, in the group order.
 */
import { boardRemoved, endLeaverAppointments, onCommunityPersonChanged, registerCommunityWork, registerSpaces } from '../../areas/intranet';
import { movementApplied, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import { subscribe } from '../../kernel/outbox';
import { registerPortImplementation } from '../../kernel/country';
import { registerNotificationType } from '../../kernel/notifications';
import { brRepresentation } from '../../packs/br/intranet';
import { genericRepresentation } from '../../packs/generic/intranet';

export function register(): void {
  registerSpaces();
  registerPortImplementation(brRepresentation, genericRepresentation);
  registerNotificationType(boardRemoved);
  registerCommunityWork();
  subscribe(movementApplied, { name: 'intranet.communitiesAfterMovement', async handle(ctx, { data }) {
    await onCommunityPersonChanged(ctx, data);
    await endLeaverAppointments(ctx, data);
  } });
  subscribe(relationshipCancelled, { name: 'intranet.communitiesAfterCancellation', handle: async (ctx, { data }) => onCommunityPersonChanged(ctx, { personId: data.personId, effectiveDate: data.startDate }) });
  subscribe(relationshipConfirmed, { name: 'intranet.communitiesAfterHire', handle: async (ctx, { data }) => onCommunityPersonChanged(ctx, { personId: data.personId, effectiveDate: data.startDate }) });
}
