/**
 * What the group's commands share: loading a request, writing an entry of its history, posting a
 * Message (and delivering a Reply in the app at once to a person who can sign in), and moving the
 * request with its audit event.
 */
import { and, eq } from 'drizzle-orm';
import { linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { AuthorKind, EventKind, HoldReason, MessageKind, RequestState, ResolutionCode } from './domain/lifecycle';
import { notFound } from './errors';
import { requestKind } from './kinds';
import { type MessageRow, type RequestRow, servicesMessage, servicesMessageDelivery, servicesRequest, servicesRequestEvent } from './schema';

export async function loadRequest(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RequestRow> {
  const query = ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound();
  return row;
}

/** The audit subject of a request: the data subject, with the relationship and Legal Entity. */
export const auditSubject = (row: Pick<RequestRow, 'id' | 'dataSubjectPersonId' | 'dataSubjectRelationshipId' | 'legalEntityId'>) => ({
  kind: requestKind,
  id: row.id,
  personId: row.dataSubjectPersonId,
  legalEntityId: row.legalEntityId,
  ...(row.dataSubjectRelationshipId ? { employmentRelationshipId: row.dataSubjectRelationshipId } : {}),
});

export async function writeEvent(ctx: CommandContext, input: {
  requestId: Id;
  kind: EventKind;
  actorPersonId: Id | null;
  fromState: RequestState | null;
  toState: RequestState;
  messageId?: Id | null;
  holdReason?: HoldReason | null;
  resolutionCode?: ResolutionCode | null;
  detail?: Readonly<Record<string, string | number | boolean | null>>;
}): Promise<Id> {
  const [row] = await ctx.tx.insert(servicesRequestEvent).values({
    organizationId: ctx.organization.id,
    requestId: input.requestId,
    kind: input.kind,
    actorPersonId: input.actorPersonId,
    at: ctx.clock.now(),
    fromState: input.fromState,
    toState: input.toState,
    messageId: input.messageId ?? null,
    holdReason: input.holdReason ?? null,
    resolutionCode: input.resolutionCode ?? null,
    detail: input.detail ?? {},
  }).returning({ id: servicesRequestEvent.id });
  return row!.id;
}

/**
 * Posts a Message. A Reply from an agent or the system to a requester who can sign in is delivered
 * in the app as it is posted; to anyone else it waits in To tell until an agent records how it
 * was given (ADR 0093).
 */
export async function postMessage(ctx: CommandContext, row: RequestRow, input: {
  kind: MessageKind;
  authorKind: AuthorKind;
  authorPersonId: Id | null;
  onBehalfByPersonId?: Id | null;
  body: string;
  relatedRequestId?: Id;
  asks?: boolean;
}): Promise<{ message: MessageRow; deliveredInApp: boolean }> {
  const now = ctx.clock.now();
  const [message] = await ctx.tx.insert(servicesMessage).values({
    organizationId: ctx.organization.id,
    requestId: row.id,
    kind: input.kind,
    authorKind: input.authorKind,
    authorPersonId: input.authorPersonId,
    onBehalfByPersonId: input.onBehalfByPersonId ?? null,
    asks: input.asks ?? false,
    body: input.body,
    relatedRequestId: input.relatedRequestId ?? null,
    postedAt: now,
  }).returning();
  let deliveredInApp = false;
  if (input.kind === 'reply' && input.authorKind !== 'requester' && await linkedUserOf(ctx, row.requesterPersonId) !== null) {
    await ctx.tx.insert(servicesMessageDelivery).values({
      organizationId: ctx.organization.id,
      messageId: message!.id,
      requestId: row.id,
      method: 'in_app',
      outcome: 'delivered',
      recordedAt: now,
      recordedByPersonId: null,
    });
    deliveredInApp = true;
  }
  return { message: message!, deliveredInApp };
}

/** Writes the request's new values with its next version, and the command's audit event naming them. */
export async function updateRequest(ctx: CommandContext, row: RequestRow, values: Partial<typeof servicesRequest.$inferInsert>, audit: {
  action: string;
  reason?: string | null;
  fields: readonly (keyof RequestRow)[];
  messageId?: Id | null;
}): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(servicesRequest)
    .set({ ...values, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: audit.action,
    subject: auditSubject(row),
    ...(audit.reason ? { reason: audit.reason } : {}),
    changes: [
      { table: servicesRequest, id: row.id, fields: audit.fields.map(field => servicesRequest[field]) },
      ...(audit.messageId ? [{ table: servicesMessage, id: audit.messageId, fields: [servicesMessage.kind, servicesMessage.body] }] : []),
    ],
  });
  return updated!;
}
