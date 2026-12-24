/**
 * Composition registration of operation group `work-access` of the `assets` area: its subject
 * kinds, Catalog, Request Type, notification types, due work, capability rules, and the level
 * ranking the equipment group's Kit merge reads. Run at boot by `server/composition/assets.ts`.
 *
 * Journey Actions, Holdings and Hiring clearance are wired here, not between the two areas.
 */
import { accessRequestOwner, accessReviewOwner, registerWorkAccess, workAccessHoldingsSource, workAccessJourneyActions } from '../../areas/assets';
import { registerStartClearance } from '../../areas/assets/ports';
import { clearanceFacts } from '../../areas/journeys';
import { registerHoldingsSource, registerJourneyAction } from '../../areas/journeys/ports';
import { registerInvolvementRule } from '../../kernel/access';

export function register(): void {
  registerWorkAccess();
  registerInvolvementRule(accessReviewOwner);
  registerInvolvementRule(accessRequestOwner);
  registerStartClearance(async (ctx, input) => {
    const facts = await clearanceFacts(ctx, input);
    return facts === null ? 'unknown' : facts.state === 'cleared' ? 'yes' : 'no';
  });
  for (const action of workAccessJourneyActions) registerJourneyAction(action);
  registerHoldingsSource(workAccessHoldingsSource);
}
