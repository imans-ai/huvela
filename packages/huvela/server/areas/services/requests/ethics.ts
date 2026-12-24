import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { eventData } from './approval';
import { auditSubject } from './common';
import { may } from './domain/lifecycle';
import { refuse } from './errors';
import { requestReferred } from './events';
import { act, reached, serviceKeyOf } from './handling';
import { HANDLING_KEY, requestKind } from './kinds';
import { ethicsProvider } from './ports';

export type EthicsReferralResult = { readonly status: 'referred'; readonly referralId: Id }
  | { readonly status: 'channel_only'; readonly address: string | null };

export const referToEthics = defineCommand('services.referToEthics', async (ctx, input: { id: Id; shareReporter: boolean }): Promise<EthicsReferralResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  const { channel, intake } = ethicsProvider();
  const status = channel ? await channel(ctx, { legalEntityId: row.legalEntityId }) : null;
  // No referral or content copy without consent; only the source reference is supplied.
  if (input.shareReporter !== true || !intake || !status?.receiving) {
    await recordAuditEvent(ctx, { action: 'services.request.ethics_address_shown', subject: auditSubject(row), changes: [] });
    return { status: 'channel_only', address: status?.address ?? null };
  }
  if (!row.restricted) throw refuse('domain_rule_violated', 'ethics_requires_restricted_request');
  if (!may('resolve', row.state, row.holdReason)) throw refuse('domain_rule_violated', 'not_in_this_state');
  const { referralId } = await intake(ctx, { source: { area: 'services', ref: { kind: requestKind, id: row.id } }, shareReporter: true, reporterPersonId: row.requesterPersonId });
  const updated = await act(ctx, row, actor, { kind: 'resolve', code: 'referred', body: `${HANDLING_KEY}.referred`, system: true });
  await publish(ctx, requestReferred, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(updated, await serviceKeyOf(ctx, row)) });
  return { status: 'referred', referralId };
});
