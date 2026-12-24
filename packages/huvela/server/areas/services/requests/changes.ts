import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { cancelCase } from '../../../kernel/approvals';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { findDesk } from '../desk/desks';
import { eventData, openServiceApproval } from './approval';
import { isActive } from './clocks';
import { auditSubject, loadRequest, postMessage, updateRequest, writeEvent } from './common';
import { notFound, refuse } from './errors';
import { requestClosed, requestResolved, requestTransferred } from './events';
import { type RequestResult, reached, serviceKeyOf } from './handling';
import { eligibleAgents } from './keys';
import { HANDLING_KEY, requestKind } from './kinds';
import { refreshLevels } from './level-work';
import { notifyRequester } from './notices';
import { routeRequest } from './routing';
import { type RequestRow, servicesMessage, servicesRequestAttachment, servicesRequestEvent } from './schema';
import { publishedService } from './submit';

export const handlingResult = (row: RequestRow): RequestResult => ({ id: row.id, state: row.state, version: row.version });

async function requireLead(ctx: CommandContext, row: RequestRow, actor: Id | null) {
  const desk = await findDesk(ctx, row.deskId);
  if (!actor || !desk.leadPersonIds.includes(actor)) throw refuse('domain_rule_violated', 'lead_only');
}

export async function transferRequest(ctx: CommandContext, row: RequestRow, actor: Id | null, serviceKey: string): Promise<RequestRow> {
  if (!isActive(row) || row.holdReason === 'opinion') throw refuse('domain_rule_violated', 'not_in_this_state');
  if (row.restricted) await requireLead(ctx, row, actor);
  const { service, version } = await publishedService(ctx, serviceKey);
  const relationship = row.requesterRelationshipId && await people(ctx).employment(ctx, { relationshipId: row.requesterRelationshipId });
  if (!relationship) throw notFound('relationship');
  const { desk, rule } = await routeRequest(ctx, { service, relationship });
  if (desk.id === row.deskId && version.id === row.serviceVersionId) throw refuse('domain_rule_violated', 'no_change');
  if (version.restricted && desk.memberPersonIds === null) throw refuse('domain_rule_violated', 'restricted_desk_requires_members');
  const pins = {
    serviceId: service.id, serviceVersionId: version.id, intakeVersionId: row.intakeVersionId ?? row.serviceVersionId,
    deskId: desk.id, dataClass: version.dataClass, restricted: version.restricted,
    reportExcluded: row.reportExcluded || row.restricted || version.restricted,
    subjectSees: row.subjectSees && (row.subjectPersonId === null || version.terms.subjectSees),
    managerSees: version.terms.managerSees,
  } as const;
  const next = { ...row, ...pins };
  const eligible = await eligibleAgents(ctx, next, desk);
  const replacingApproval = row.holdReason === 'approval';
  const caseId = await openServiceApproval(ctx, next, service, version, desk.key, String(row.version + 1));
  const state = caseId ? 'on_hold' : replacingApproval ? 'open' : row.state;
  const holdReason = caseId ? 'approval' : replacingApproval ? null : row.holdReason;
  const updated = await updateRequest(ctx, row, {
    ...pins, state, holdReason, approvalCaseId: caseId,
    assigneePersonId: row.deskId === desk.id && eligible.some(item => item.personId === row.assigneePersonId) ? row.assigneePersonId : null,
    uncovered: eligible.length === 0,
  }, { action: 'services.request.transferred', fields: ['serviceVersionId', 'intakeVersionId', 'deskId', 'dataClass', 'restricted', 'reportExcluded', 'assigneePersonId', 'uncovered', 'state', 'approvalCaseId'] });
  if (replacingApproval && row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'services.request.transferred' });
  const attachments = await ctx.tx.update(servicesRequestAttachment).set({ dataClass: version.dataClass })
    .where(and(eq(servicesRequestAttachment.organizationId, ctx.organization.id), eq(servicesRequestAttachment.requestId, row.id)))
    .returning({ id: servicesRequestAttachment.id });
  if (attachments.length > 0) await recordAuditEvent(ctx, {
    action: 'services.attachments.reclassified', subject: auditSubject(row),
    changes: attachments.map(({ id }) => ({ table: servicesRequestAttachment, id, fields: [servicesRequestAttachment.dataClass] })),
  });
  await writeEvent(ctx, { requestId: row.id, kind: 'transferred', actorPersonId: actor, fromState: row.state, toState: state, holdReason, detail: { rule, fromDeskId: row.deskId, toDeskId: desk.id } });
  await publish(ctx, requestTransferred, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(updated, service.key) });
  return refreshLevels(ctx, updated);
}

export const transfer = defineCommand('services.transfer', async (ctx, input: { id: Id; serviceKey: string }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return handlingResult(await transferRequest(ctx, row, actor, input.serviceKey));
});

export const withhold = defineCommand('services.withhold', async (ctx, input: { id: Id; messageId: Id; reason: string }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  await requireLead(ctx, row, actor);
  const reason = input.reason.trim();
  if (!reason || [...reason].length > 500) throw refuse('invalid_input', 'withhold_reason', ['reason']);
  const [message] = await ctx.tx.select().from(servicesMessage).where(and(eq(servicesMessage.organizationId, ctx.organization.id), eq(servicesMessage.requestId, row.id), eq(servicesMessage.id, input.messageId)));
  if (!message) throw notFound('message');
  if (message.kind !== 'reply') throw refuse('domain_rule_violated', 'not_a_reply');
  const [existing] = await ctx.tx.select({ id: servicesRequestEvent.id }).from(servicesRequestEvent).where(and(
    eq(servicesRequestEvent.organizationId, ctx.organization.id), eq(servicesRequestEvent.requestId, row.id), eq(servicesRequestEvent.messageId, message.id), eq(servicesRequestEvent.kind, 'withheld'),
  ));
  if (existing) throw refuse('domain_rule_violated', 'already_withheld');
  const id = await writeEvent(ctx, { requestId: row.id, kind: 'withheld', actorPersonId: actor, fromState: row.state, toState: row.state, messageId: message.id });
  const updated = await updateRequest(ctx, row, {}, { action: 'services.request.withheld', reason, fields: ['updatedAt'] });
  await recordAuditEvent(ctx, { action: 'services.message.withheld', subject: auditSubject(row), changes: [{ table: servicesRequestEvent, id, fields: [servicesRequestEvent.kind, servicesRequestEvent.messageId] }] });
  return handlingResult(await refreshLevels(ctx, updated));
});

export const markDuplicate = defineCommand('services.markDuplicate', async (ctx, input: { id: Id; survivorId: Id }): Promise<RequestResult> => {
  if (input.id === input.survivorId) throw refuse('invalid_input', 'same_request', ['survivorId']);
  // Lock in a stable order even for two agents attempting opposite merges.
  for (const id of [input.id, input.survivorId].sort()) await loadRequest(ctx, id, { lock: true });
  const { row, actor } = await reached(ctx, input.id, 'desk');
  const { row: survivor } = await reached(ctx, input.survivorId, 'desk', { version: false });
  if (!isActive(row) || !isActive(survivor) || row.holdReason === 'approval' || row.holdReason === 'opinion') throw refuse('domain_rule_violated', 'not_in_this_state');
  if (row.requesterPersonId !== survivor.requesterPersonId || row.deskId !== survivor.deskId || row.restricted !== survivor.restricted) {
    throw refuse('domain_rule_violated', 'incompatible_duplicate');
  }
  const { message } = await postMessage(ctx, survivor, { kind: 'reply', authorKind: 'system', authorPersonId: null, body: `${HANDLING_KEY}.duplicate`, relatedRequestId: row.id });
  await updateRequest(ctx, survivor, {}, { action: 'services.request.duplicate_linked', fields: ['updatedAt'], messageId: message.id });
  await writeEvent(ctx, { requestId: survivor.id, kind: 'duplicated', actorPersonId: actor, fromState: survivor.state, toState: survivor.state, messageId: message.id });
  const now = ctx.clock.now();
  const updated = await updateRequest(ctx, row, { mergedInto: survivor.id, state: 'closed', resolutionCode: 'duplicate', resolvedAt: now, closedAt: now, holdReason: null, newMessage: false }, {
    action: 'services.request.duplicated', fields: ['mergedInto', 'state', 'resolutionCode', 'resolvedAt', 'closedAt'],
  });
  await writeEvent(ctx, { requestId: row.id, kind: 'duplicated', actorPersonId: actor, fromState: row.state, toState: 'closed', resolutionCode: 'duplicate' });
  const event = { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(updated, await serviceKeyOf(ctx, row)) };
  await publish(ctx, requestResolved, { ...event, data: { ...event.data, code: 'duplicate' } });
  await publish(ctx, requestClosed, event);
  await notifyRequester(ctx, updated, 'request_resolved', 'duplicate');
  await refreshLevels(ctx, survivor);
  return handlingResult(await refreshLevels(ctx, updated));
});
