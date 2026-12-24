/**
 * Composition registration of operation group `moderation` of the `intranet` area: its subject
 * kinds, notification types, the item clock of cases, the capability rules of
 * `huvela.intranet.moderate`, the merge re-pointing, and the ethics channel's intake:
 * governance's `referToEthics` and `ethicsChannelStatus`, which the intranet may not
 * import itself.
 */
import { ethicsChannelStatus, referToEthics } from '../../areas/governance';
import { registerModeration } from '../../areas/intranet';
import { registerEthicsIntake } from '../../areas/intranet/ports';

export function register(): void {
  registerModeration();
  registerEthicsIntake({
    status: async (ctx, input) => {
      const status = await ethicsChannelStatus(ctx, { legalEntityId: input.legalEntityId });
      return { receiving: status.receiving, address: status.address };
    },
    refer: async (ctx, input) => referToEthics(ctx, {
      source: { area: 'intranet', ref: input.ref },
      shareReporter: input.shareReporter,
      reporterPersonId: input.reporterPersonId,
    }),
  });
}
