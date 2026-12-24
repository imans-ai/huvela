/**
 * Composition registration of operation group `requests` of the `services` area: its subject kind,
 * the Request Type `services.service_approval`, its notification types, the capability
 * `huvela.services.handle` and the request source `services.requests` of My requests. Run at boot
 * by `server/composition/services.ts`, in the group order.
 */
import { catchUpServicesRetention, draftExpire, expireDrafts, registerRequests, requestRetention, trackEndedServiceRequests } from '../../areas/services';
import { registerServiceEthics } from '../../areas/services/ports';
import { ethicsChannelStatus, referToEthics } from '../../areas/governance';
import { movementApplied } from '../../areas/people';
import { subscribe } from '../../kernel/outbox';
import { registerItemClock } from '../../kernel/privacy';
import { registerHourlyWork, registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  registerRequests();
  registerItemClock(requestRetention);
  registerWorkHandler(draftExpire, async (ctx, { payload }) => {
    await expireDrafts(ctx, payload);
  });
  registerHourlyWork('services.retentionCatchUp', catchUpServicesRetention);
  subscribe(movementApplied, { name: 'services.refreshRequestRetention', async handle(ctx, { data }) {
    if (data.type === 'termination') await trackEndedServiceRequests(ctx, data.relationshipId);
  } });
  registerServiceEthics({ channel: ethicsChannelStatus, intake: referToEthics });
}
