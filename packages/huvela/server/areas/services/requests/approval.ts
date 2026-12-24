/**
 * The one approvals Request Type of the area, `services.service_approval`: a Service whose version
 * says `approval: 'before_work'` opens a case at submission and the request waits `on_hold` for
 * `approval`. The default route is one Stage of the line manager, with HR's generalists as the
 * fallback; Route Variants conditioned on the Service are Organization data. The approver reads the
 * facts below and the requester's name, never the stream or the answers.
 *
 * The effect, in the deciding transaction: approved, the request is `open` for the Desk (approval
 * is not fulfilment); rejected, it is `resolved` as `declined` with a system Reply; returned,
 * withdrawn, expired or cancelled, it is `open` again for the Desk to decide what follows. An
 * outcome about another case, or about a request no longer waiting for it, changes nothing.
 */
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { UNKNOWN, people } from '../../../kernel/people-port';
import type { DeskServiceRow, ServiceVersionRow } from '../offer/desk-services';
import { loadRequest, postMessage, updateRequest, writeEvent } from './common';
import { refuse } from './errors';
import { requestResolved } from './events';
import { REQUESTS_KEY, requestKind } from './kinds';
import { refreshLevels } from './level-work';
import { notifyRequester } from './notices';
import { servicesToday } from '../offer/kinds';
import type { RequestRow } from './schema';

export const SERVICE_APPROVAL = 'services.service_approval';

export async function openServiceApproval(ctx: CommandContext, row: RequestRow, service: DeskServiceRow, version: ServiceVersionRow, deskKey: string, revision: string): Promise<Id | null> {
  if (version.terms.approval !== 'before_work') return null;
  const setting = row.dataSubjectRelationshipId ? await people(ctx).workSetting(ctx, { relationshipId: row.dataSubjectRelationshipId, on: servicesToday(ctx) }) : null;
  const opened = await openCase(ctx, {
    requestType: SERVICE_APPROVAL,
    subject: { kind: requestKind, id: row.id, personId: row.dataSubjectPersonId, relationshipId: row.dataSubjectRelationshipId, legalEntityId: row.legalEntityId },
    revision,
    facts: { service_key: service.key, category: service.category, legal_entity: row.legalEntityId, desk: deskKey, ...(setting && setting !== UNKNOWN ? { establishment: setting.establishmentId } : {}) },
    requesterPersonId: row.requesterPersonId,
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_approver');
  return opened.caseId;
}

/** The body key of the system Reply a rejection posts; system Messages are copy keys, rendered for the reader. */
export const DECLINED_BODY = `${REQUESTS_KEY}.system.approval_declined`;

/** What the event of a resolved request carries; a restricted one names no Service. */
export const eventData = (row: RequestRow, serviceKey: string) => ({
  requestId: row.id,
  deskId: row.deskId,
  legalEntityId: row.legalEntityId,
  serviceKey: row.restricted ? null : serviceKey,
});

async function applyApproval(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await loadRequest(ctx, resolution.subject.id as Id, { lock: true });
  if (row.approvalCaseId !== resolution.caseId || row.state !== 'on_hold' || row.holdReason !== 'approval') return;
  if (resolution.state === 'rejected') {
    const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: 'system', authorPersonId: null, body: DECLINED_BODY });
    const updated = await updateRequest(ctx, row, { state: 'resolved', holdReason: null, resolutionCode: 'declined', resolvedAt: ctx.clock.now(), newMessage: false }, {
      action: 'services.request.approval_rejected',
      fields: ['state', 'holdReason', 'resolutionCode'],
      messageId: message.id,
    });
    await writeEvent(ctx, { requestId: row.id, kind: 'rejected', actorPersonId: null, fromState: row.state, toState: 'resolved', messageId: message.id, resolutionCode: 'declined' });
    await refreshLevels(ctx, updated);
    await publish(ctx, requestResolved, {
      subject: { kind: requestKind, id: row.id },
      legalEntityId: row.legalEntityId,
      data: { ...eventData(updated, String(resolution.facts.service_key ?? '')), code: 'declined' },
    });
    await notifyRequester(ctx, updated, 'request_resolved', `approval:${resolution.caseId}`);
    return;
  }
  const updated = await updateRequest(ctx, row, { state: 'open', holdReason: null }, {
    action: resolution.state === 'approved' ? 'services.request.approved' : 'services.request.approval_closed',
    fields: ['state', 'holdReason'],
  });
  await writeEvent(ctx, {
    requestId: row.id,
    kind: resolution.state === 'approved' ? 'approved' : 'resumed',
    actorPersonId: null,
    fromState: row.state,
    toState: 'open',
    detail: { outcome: resolution.state },
  });
  await refreshLevels(ctx, updated);
}

export const serviceApprovalType = defineRequestType({
  key: SERVICE_APPROVAL,
  labelKey: `${REQUESTS_KEY}.request_types.service_approval`,
  subjectKind: 'service_request',
  facts: {
    service_key: 'text',
    category: 'code',
    legal_entity: 'legal_entity',
    establishment: 'text',
    desk: 'code',
  },
  defaultRoute: {
    stages: [{
      key: 'manager',
      label: `${REQUESTS_KEY}.stages.manager`,
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'any' },
      due: { amount: 2, unit: 'business_days' },
      reminders: [1],
    }],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  onResolved: applyApproval,
});
