/**
 * The governance landing's summary: what needs attention, each count only for a viewer who may open
 * the page it leads to (`null` otherwise). Requests count only the Persons the viewer may see.
 */
import { defineQuery } from '../../kernel/http';
import { failedDeliveries } from '../../kernel/outbox';
import { listDisposalBatches, listHolds } from '../../kernel/privacy';
import { listIncidents } from './incidents';
import { AUDIT_VIEW, GOVERNANCE_VIEW, requirePermission } from './permissions';
import { requestCounts } from './requests';

export interface GovernanceOverview {
  readonly requests: { readonly open: number; readonly overdue: number };
  readonly incidents: { readonly open: number; readonly overdue: number };
  readonly holdsInForce: number | null;
  readonly batchesAwaitingApproval: number | null;
  readonly failedDeliveries: number | null;
}

const PRIVACY_READERS = ['huvela.privacy.view', 'huvela.privacy.manage'] as const;

/** Counts of open and overdue requests and incidents, holds in force, batches awaiting approval and failed deliveries. */
export const governanceOverview = defineQuery('governance.overview', async (ctx, _input: Record<string, never>): Promise<GovernanceOverview> => {
  requirePermission(ctx, GOVERNANCE_VIEW);
  const canPrivacy = PRIVACY_READERS.some(code => ctx.can(code));
  const incidents = await listIncidents(ctx, {});
  return {
    requests: await requestCounts(ctx),
    incidents: { open: incidents.length, overdue: incidents.filter(item => item.duties.some(duty => duty.standing === 'overdue')).length },
    holdsInForce: canPrivacy ? (await listHolds(ctx, {})).length : null,
    batchesAwaitingApproval: canPrivacy ? (await listDisposalBatches(ctx, {})).filter(batch => batch.state === 'proposed').length : null,
    failedDeliveries: ctx.can(AUDIT_VIEW) ? (await failedDeliveries(ctx, { limit: 500 })).length : null,
  };
});
