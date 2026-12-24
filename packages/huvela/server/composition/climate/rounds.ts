/**
 * Composition registration of operation group `rounds` of the `climate` area: the subject kinds of
 * Rounds and Series and the due work `climate.openRound` and `climate.closeRound`. Run at boot by
 * `server/composition/climate.ts`, in the group order.
 */
import { registerRounds, registerSpeakUpLink } from '../../areas/climate';
import { ethicsChannelStatus } from '../../areas/governance';
import { askHrLink } from '../../areas/services';
import { accessContext } from '../../kernel/access';
import { people } from '../../kernel/people-port';

export function register(): void {
  registerRounds();
  registerSpeakUpLink('hr', ctx => askHrLink(ctx, {}));
  registerSpeakUpLink('ethics', async (ctx) => {
    const { relationshipIds } = await accessContext(ctx);
    const relationshipId = relationshipIds[0];
    if (!relationshipId) return null;
    const employment = await people(ctx).employment(ctx, { relationshipId });
    return employment ? ethicsChannelStatus(ctx, { legalEntityId: employment.legalEntityId }) : null;
  });
}
