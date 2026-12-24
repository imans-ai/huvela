/**
 * Working on a Service Request (ADR 0092, ADR 0093). Every command takes the request's version
 * (`If-Match`) and acts through one lens, `requester` or `desk`, refusing as `not_found` a request
 * the viewer cannot read through it (ADR 0091: two lenses, never one that guesses).
 *
 * - `reply(ctx, { id, lens, body })`: a Reply. From the Desk it counts as an answer and tells the
 *   requester; from the requester it reopens a request that waited for them, or flags a new
 *   message on one on hold.
 * - `askRequester(ctx, { id, body })`: a Desk Reply that asks for something; the request waits for
 *   the requester.
 * - `addNote(ctx, { id, body })`: an Internal Note, read only by Desk Agents.
 * - `hold(ctx, { id, reason })` (`third_party`, `scheduled`) and `resume(ctx, { id })`.
 * - `resolve(ctx, { id, code, body })`: with a closing Reply and a code (`answered`, `done`,
 *   `declined`, `referred`).
 * - `cancel(ctx, { id, lens, reason? })`: the requester before resolution; an agent with a reason.
 *   A pending Approval Case is cancelled with it.
 * - `recordDelivery(ctx, { id, messageId, method, outcome })`: that a Reply was given in person or
 *   by phone, or printed, or that an attempt failed (ADR 0093). Only a delivery in person or by
 *   phone takes a Reply out of To tell; a printout alone delivers nothing.
 *
 * A Service Request's version, Data Class and restriction are never changed here (invariant 4).
 * `act` is the write path behind the commands, for the demo, which acts as the story's agents.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { cancelCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { servicesDeskService } from '../offer/schema';
import { eventData } from './approval';
import { type RequestAttachmentInput, storeAttachments } from './attachments';
import { auditSubject, loadRequest, postMessage, updateRequest, writeEvent } from './common';
import {
  AGENT_HOLD_REASONS, AGENT_RESOLUTION_CODES, type Action, DELIVERY_OUTCOMES, type DeliveryMethod, type DeliveryOutcome, type HoldReason, RECORDED_METHODS,
  type ResolutionCode, messageBody, may, stateAfter,
} from './domain/lifecycle';
import { notFound, refuse } from './errors';
import { requestCancelled, requestResolved } from './events';
import { agentReach, requesterReach } from './keys';
import { requestKind } from './kinds';
import { refreshLevels } from './level-work';
import { notifyRequester } from './notices';
import { cancelOpinion } from './opinions';
import { type RequestRow, servicesMessage, servicesMessageDelivery } from './schema';

export type Lens = 'requester' | 'desk';

export interface RequestResult {
  readonly id: Id;
  readonly state: RequestRow['state'];
  readonly version: number;
}

/** One thing done to a request, as the commands and the demo name it. */
export type RequestAction
  = | { readonly kind: 'reply'; readonly lens: Lens; readonly body: string; readonly attachments?: readonly RequestAttachmentInput[] }
    | { readonly kind: 'ask'; readonly body: string }
    | { readonly kind: 'note'; readonly body: string }
    | { readonly kind: 'hold'; readonly reason: HoldReason }
    | { readonly kind: 'resume' }
    | { readonly kind: 'resolve'; readonly code: ResolutionCode; readonly body: string; readonly system?: boolean; readonly onMessage?: (id: Id) => Promise<void> }
    | { readonly kind: 'cancel'; readonly lens: Lens; readonly reason?: string | null }
    | { readonly kind: 'deliver'; readonly messageId: Id; readonly method: DeliveryMethod; readonly outcome: DeliveryOutcome };

const resultOf = (row: RequestRow): RequestResult => ({ id: row.id, state: row.state, version: row.version });

const lensOf = (lens: unknown): Lens => (lens === 'desk' ? 'desk' : 'requester');

/** The request, locked, if the viewer reaches it through the lens; `not_found` otherwise. */
export async function reached(ctx: CommandContext, id: Id, lens: Lens, options: { version?: boolean } = {}): Promise<{ row: RequestRow; actor: Id | null }> {
  const row = await loadRequest(ctx, id, { lock: true });
  const reach = lens === 'desk' ? await agentReach(ctx, [row]) : await requesterReach(ctx, [row]);
  if (!reach.has(row.id)) throw notFound();
  const actor = await linkedPersonOf(ctx);
  if (lens === 'requester' && row.requesterPersonId !== actor) throw refuse('domain_rule_violated', 'requester_only');
  if (options.version !== false) ctx.expectVersion(row.version);
  return { row, actor };
}

function bodyOf(body: unknown): string {
  const checked = messageBody(body);
  if ('problem' in checked) throw refuse('invalid_input', checked.problem, ['body']);
  return checked.body;
}

function allowed(row: RequestRow, action: Action): void {
  if (!may(action, row.state, row.holdReason)) throw refuse('domain_rule_violated', 'not_in_this_state', null, { state: row.state });
}

export async function serviceKeyOf(ctx: CommandContext, row: RequestRow): Promise<string> {
  const [found] = await ctx.tx.select({ key: servicesDeskService.key }).from(servicesDeskService)
    .where(and(eq(servicesDeskService.organizationId, ctx.organization.id), eq(servicesDeskService.id, row.serviceId)));
  return found?.key ?? '';
}

/** Does one action to a request the caller already reached, as `actor`; returns the request after it. */
export async function act(ctx: CommandContext, row: RequestRow, actor: Id | null, action: RequestAction): Promise<RequestRow> {
  return refreshLevels(ctx, await applyAction(ctx, row, actor, action));
}

async function applyAction(ctx: CommandContext, row: RequestRow, actor: Id | null, action: RequestAction): Promise<RequestRow> {
  switch (action.kind) {
    case 'reply': {
      const body = bodyOf(action.body);
      if (action.lens === 'requester') {
        allowed(row, 'requester_reply');
        const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: 'requester', authorPersonId: row.requesterPersonId, body });
        await storeAttachments(ctx, row, action.attachments, message.id);
        const state = stateAfter('requester_reply', row.state);
        const updated = await updateRequest(ctx, row, { state, newMessage: state === 'on_hold' }, { action: 'services.request.requester_replied', fields: ['state', 'newMessage'], messageId: message.id });
        await writeEvent(ctx, { requestId: row.id, kind: 'requester_replied', actorPersonId: actor, fromState: row.state, toState: state, messageId: message.id });
        return updated;
      }
      allowed(row, 'reply');
      const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: 'agent', authorPersonId: actor, body });
      await storeAttachments(ctx, row, action.attachments, message.id);
      const updated = await updateRequest(ctx, row, { answered: true, newMessage: false }, { action: 'services.request.replied', fields: ['answered'], messageId: message.id });
      await writeEvent(ctx, { requestId: row.id, kind: 'replied', actorPersonId: actor, fromState: row.state, toState: row.state, messageId: message.id });
      await notifyRequester(ctx, updated, 'reply_posted', message.id);
      return updated;
    }
    case 'ask': {
      allowed(row, 'ask');
      const body = bodyOf(action.body);
      const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: 'agent', authorPersonId: actor, body, asks: true });
      const updated = await updateRequest(ctx, row, { state: 'waiting_requester', holdReason: null, answered: true, newMessage: false }, {
        action: 'services.request.asked',
        fields: ['state', 'answered'],
        messageId: message.id,
      });
      await writeEvent(ctx, { requestId: row.id, kind: 'asked', actorPersonId: actor, fromState: row.state, toState: 'waiting_requester', messageId: message.id });
      await notifyRequester(ctx, updated, 'waiting_for_you', message.id);
      return updated;
    }
    case 'note': {
      allowed(row, 'note');
      const body = bodyOf(action.body);
      const { message } = await postMessage(ctx, row, { kind: 'internal_note', authorKind: 'agent', authorPersonId: actor, body });
      const updated = await updateRequest(ctx, row, { newMessage: false }, { action: 'services.request.noted', fields: ['newMessage'], messageId: message.id });
      await writeEvent(ctx, { requestId: row.id, kind: 'noted', actorPersonId: actor, fromState: row.state, toState: row.state, messageId: message.id });
      return updated;
    }
    case 'hold': {
      if (!(AGENT_HOLD_REASONS as readonly string[]).includes(action.reason)) throw refuse('invalid_input', 'unknown_hold_reason', ['reason']);
      allowed(row, 'hold');
      const updated = await updateRequest(ctx, row, { state: 'on_hold', holdReason: action.reason, newMessage: false }, { action: 'services.request.held', fields: ['state', 'holdReason'] });
      await writeEvent(ctx, { requestId: row.id, kind: 'held', actorPersonId: actor, fromState: row.state, toState: 'on_hold', holdReason: action.reason });
      return updated;
    }
    case 'resume': {
      allowed(row, 'resume');
      const updated = await updateRequest(ctx, row, { state: 'open', holdReason: null, newMessage: false }, { action: 'services.request.resumed', fields: ['state', 'holdReason'] });
      await writeEvent(ctx, { requestId: row.id, kind: 'resumed', actorPersonId: actor, fromState: row.state, toState: 'open' });
      return updated;
    }
    case 'resolve': {
      if (!(AGENT_RESOLUTION_CODES as readonly string[]).includes(action.code)) throw refuse('invalid_input', 'unknown_resolution_code', ['code']);
      allowed(row, 'resolve');
      const body = bodyOf(action.body);
      const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: action.system ? 'system' : 'agent', authorPersonId: actor, body });
      await action.onMessage?.(message.id);
      const updated = await updateRequest(ctx, row, { state: 'resolved', holdReason: null, resolutionCode: action.code, resolvedAt: ctx.clock.now(), answered: true, newMessage: false }, {
        action: 'services.request.resolved',
        fields: ['state', 'resolutionCode'],
        messageId: message.id,
      });
      await writeEvent(ctx, { requestId: row.id, kind: 'resolved', actorPersonId: actor, fromState: row.state, toState: 'resolved', messageId: message.id, resolutionCode: action.code });
      await publish(ctx, requestResolved, {
        subject: { kind: requestKind, id: row.id },
        legalEntityId: row.legalEntityId,
        data: { ...eventData(updated, await serviceKeyOf(ctx, row)), code: action.code },
      });
      await notifyRequester(ctx, updated, 'request_resolved', message.id);
      return updated;
    }
    case 'cancel': {
      allowed(row, 'cancel');
      const reason = typeof action.reason === 'string' && action.reason.trim() !== '' ? action.reason.trim() : null;
      if (action.lens === 'desk' && reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
      if (reason !== null && [...reason].length > 500) throw refuse('invalid_input', 'reason_too_long', ['reason']);
      if (row.approvalCaseId && row.state === 'on_hold' && row.holdReason === 'approval') await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'services.request.cancelled' });
      if (row.holdReason === 'opinion') await cancelOpinion(ctx, row);
      const updated = await updateRequest(ctx, row, { state: 'cancelled', holdReason: null, cancelledAt: ctx.clock.now(), cancelReason: reason, newMessage: false }, {
        action: 'services.request.cancelled',
        reason,
        fields: ['state', 'cancelReason'],
      });
      await writeEvent(ctx, { requestId: row.id, kind: 'cancelled', actorPersonId: actor, fromState: row.state, toState: 'cancelled', detail: { by: action.lens } });
      await publish(ctx, requestCancelled, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(updated, await serviceKeyOf(ctx, row)) });
      return updated;
    }
    case 'deliver': {
      if (!(RECORDED_METHODS as readonly string[]).includes(action.method)) throw refuse('invalid_input', 'unknown_method', ['method']);
      if (!(DELIVERY_OUTCOMES as readonly string[]).includes(action.outcome)) throw refuse('invalid_input', 'unknown_outcome', ['outcome']);
      const [message] = await ctx.tx.select().from(servicesMessage)
        .where(and(eq(servicesMessage.organizationId, ctx.organization.id), eq(servicesMessage.id, action.messageId), eq(servicesMessage.requestId, row.id)));
      if (!message) throw notFound('message');
      if (message.kind !== 'reply' || message.authorKind === 'requester') throw refuse('domain_rule_violated', 'not_a_desk_reply', ['messageId']);
      const [delivery] = await ctx.tx.insert(servicesMessageDelivery).values({
        organizationId: ctx.organization.id,
        messageId: message.id,
        requestId: row.id,
        method: action.method,
        outcome: action.outcome,
        recordedAt: ctx.clock.now(),
        recordedByPersonId: actor,
      }).returning();
      const updated = await updateRequest(ctx, row, {}, { action: 'services.request.delivery_recorded', fields: ['updatedAt'] });
      await recordAuditEvent(ctx, {
        action: 'services.message.delivery_recorded',
        subject: auditSubject(row),
        changes: [{ table: servicesMessageDelivery, id: delivery!.id, fields: [servicesMessageDelivery.method, servicesMessageDelivery.outcome] }],
      });
      await writeEvent(ctx, { requestId: row.id, kind: 'delivered', actorPersonId: actor, fromState: row.state, toState: row.state, messageId: message.id, detail: { method: action.method, outcome: action.outcome } });
      return updated;
    }
  }
}

/** A Reply, from the Desk or from the requester. */
export const reply = defineCommand('services.reply', async (ctx, input: { id: Id; lens: Lens; body: string; attachments?: readonly RequestAttachmentInput[] | undefined }): Promise<RequestResult> => {
  const lens = lensOf(input.lens);
  const { row, actor } = await reached(ctx, input.id, lens);
  return resultOf(await act(ctx, row, actor, { kind: 'reply', lens, body: input.body, ...(input.attachments ? { attachments: input.attachments } : {}) }));
});

/** A Desk Reply that asks the requester for something. */
export const askRequester = defineCommand('services.askRequester', async (ctx, input: { id: Id; body: string }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'ask', body: input.body }));
});

/** An Internal Note, which the requester never reads. */
export const addNote = defineCommand('services.addNote', async (ctx, input: { id: Id; body: string }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'note', body: input.body }));
});

/** Puts a request on hold, waiting for a third party or a date. */
export const hold = defineCommand('services.hold', async (ctx, input: { id: Id; reason: HoldReason }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'hold', reason: input.reason }));
});

/** Takes a request off hold. */
export const resume = defineCommand('services.resume', async (ctx, input: { id: Id }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'resume' }));
});

/** Resolves a request with a closing Reply and a code. */
export const resolve = defineCommand('services.resolve', async (ctx, input: { id: Id; code: ResolutionCode; body: string }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'resolve', code: input.code, body: input.body }));
});

/** Cancels a request before resolution: the requester, or an agent with a reason. */
export const cancel = defineCommand('services.cancel', async (ctx, input: { id: Id; lens: Lens; reason?: string | null }): Promise<RequestResult> => {
  const lens = lensOf(input.lens);
  const { row, actor } = await reached(ctx, input.id, lens);
  return resultOf(await act(ctx, row, actor, { kind: 'cancel', lens, reason: input.reason ?? null }));
});

/** Records how a Desk Reply was given to the person (ADR 0093). */
export const recordDelivery = defineCommand('services.recordDelivery', async (ctx, input: { id: Id; messageId: Id; method: DeliveryMethod; outcome: DeliveryOutcome }): Promise<RequestResult> => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return resultOf(await act(ctx, row, actor, { kind: 'deliver', messageId: input.messageId, method: input.method, outcome: input.outcome }));
});
