import { and, desc, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { activeAnchor, authorizeSelf, careerDenied, careerLens, careerMissing, careerRefused, careerSelf, careerTeam, careerToday, careerView, inOrganization, managerFor } from '../profile/access';
import { acknowledgeSummaryInput, planConversationInput, recordConversationInput } from './model';
import { careerConversation as c, careerConversationNote as n } from './schema';

export const conversationKind = defineSubjectKind('career_conversation');
export const conversationHeld = defineEventType('career.conversation.held.v1', z.object({ conversationId: Id.schema }));
type Conversation = typeof c.$inferSelect;
const scope = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, c), eq(c.id, id));

export function conversationMembers(ctx: OperationContext, actorPersonId: Id) {
  return sql`select ${c.id}, 'counterpart'::text, '-infinity'::date, null::date from ${c}
    where ${c.organizationId} = ${ctx.organization.id} and ${c.counterpartId} = ${actorPersonId}`;
}

async function audit(ctx: CommandContext, row: Conversation, action: string, noteId?: Id) {
  await recordAuditEvent(ctx, { action: `career.conversation.${action}`, subject: { ...row, kind: conversationKind, employmentRelationshipId: row.relationshipId },
    changes: [{ table: c, id: row.id, fields: [c.state, c.summary, c.acknowledgedOn, c.nextSteps, c.shareWithHR, c.shareWithManager] },
      ...(noteId ? [{ table: n, id: noteId, fields: [n.note] }] : [])] });
}

export const planConversation = defineCommand('career.planConversation', async (ctx, raw: z.input<typeof planConversationInput>) => {
  const { relationshipId, ...input } = planConversationInput.parse(raw);
  const anchor = await activeAnchor(ctx, relationshipId);
  const actor = await linkedPersonOf(ctx);
  if (!actor || input.counterpartId === anchor.personId || (actor !== anchor.personId && actor !== input.counterpartId)) throw careerDenied();
  const manager = input.role === 'manager' ? (await managerFor(ctx, relationshipId)).current : null;
  if (input.role === 'manager' && (!manager || (await people(ctx).employment(ctx, { relationshipId: manager }))?.personId !== input.counterpartId)) throw careerDenied();
  if (input.role === 'mentor') throw careerRefused('mentoring_unavailable');
  if (actor === anchor.personId) {
    await authorizeSelf(ctx, anchor);
    if (input.role !== 'manager') throw careerDenied();
  }
  else await authorize(ctx, { capability: input.role === 'manager' ? careerTeam : careerView, subject: anchor, classes: ['development'] });
  const [row] = await ctx.tx.insert(c).values({ ...input, ...anchor, organizationId: ctx.organization.id, state: 'planned', nextSteps: [] }).returning();
  if (!row) throw careerRefused('conversation_changed');
  await audit(ctx, row, 'planned');
  return { id: row.id, version: row.version };
});

async function lockParticipant(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(c).where(scope(ctx, id)).for('update');
  if (!row) throw careerMissing('career_conversation');
  const actor = await linkedPersonOf(ctx);
  if (!actor || (actor !== row.personId && actor !== row.counterpartId)) throw careerDenied();
  if (actor === row.personId) await authorizeSelf(ctx, row);
  else if (!ctx.can(careerSelf)) throw careerDenied();
  ctx.expectVersion(row.version);
  return { row, actor };
}

export const recordConversation = defineCommand('career.recordConversation', async (ctx, raw: z.input<typeof recordConversationInput>) => {
  const input = recordConversationInput.parse(raw);
  const { row, actor } = await lockParticipant(ctx, input.conversationId);
  if (row.state === 'cancelled' || (input.cancel && row.state !== 'planned')) throw careerRefused('conversation_not_open');
  if ((input.shareWithHR !== undefined || input.shareWithManager !== undefined) && actor !== row.personId) throw careerDenied();
  if (input.summary && row.summaryAuthorId && (row.summaryAuthorId !== actor || row.acknowledgedOn)) throw careerRefused('summary_already_recorded');
  if (input.summary && row.date > careerToday(ctx)) throw careerRefused('conversation_not_yet_due');
  if (input.nextSteps && !input.summary && (row.state !== 'held' || row.acknowledgedOn)) throw careerRefused('next_steps_not_editable');
  let manager = row.shareWithManager;
  if (input.shareWithManager !== undefined) {
    manager = input.shareWithManager ? (await managerFor(ctx, row.relationshipId)).substantive : null;
    if (input.shareWithManager && !manager) throw careerRefused('no_current_manager');
  }
  const [updated] = await ctx.tx.update(c).set({ state: input.cancel ? 'cancelled' : input.summary ? 'held' : row.state,
    summary: input.summary ?? row.summary, summaryAuthorId: input.summary ? actor : row.summaryAuthorId, nextSteps: input.nextSteps ?? row.nextSteps,
    shareWithHR: input.shareWithHR ?? row.shareWithHR, shareWithManager: manager, version: row.version + 1 }).where(scope(ctx, row.id)).returning();
  if (!updated) throw careerRefused('conversation_changed');
  let noteId: Id | undefined;
  if (input.privateNote === null) {
    const [removed] = await ctx.tx.delete(n).where(and(inOrganization(ctx, n), eq(n.conversationId, row.id), eq(n.authorId, actor))).returning({ id: n.id });
    noteId = removed?.id;
  }
  else if (input.privateNote !== undefined) {
    const [saved] = await ctx.tx.insert(n).values({ organizationId: ctx.organization.id, conversationId: row.id, authorId: actor, note: input.privateNote })
      .onConflictDoUpdate({ target: [n.organizationId, n.conversationId, n.authorId], set: { note: input.privateNote } }).returning({ id: n.id });
    noteId = saved?.id;
  }
  const held = row.state === 'planned' && updated.state === 'held';
  await audit(ctx, updated, held ? 'held' : input.cancel ? 'cancelled' : 'updated', noteId);
  if (held) await publish(ctx, conversationHeld, { subject: { kind: conversationKind, id: row.id }, legalEntityId: row.legalEntityId, data: { conversationId: row.id } });
  return { id: updated.id, version: updated.version };
});

export const acknowledgeSummary = defineCommand('career.acknowledgeSummary', async (ctx, raw: z.input<typeof acknowledgeSummaryInput>) => {
  const input = acknowledgeSummaryInput.parse(raw);
  const { row, actor } = await lockParticipant(ctx, input.conversationId);
  if (row.summaryAuthorId === actor) throw careerDenied();
  if (row.state !== 'held' || !row.summaryAuthorId || row.acknowledgedOn) throw careerRefused('summary_not_pending');
  const [updated] = await ctx.tx.update(c).set({ acknowledgedOn: careerToday(ctx), comment: input.comment ?? null, version: row.version + 1 }).where(scope(ctx, row.id)).returning();
  if (!updated) throw careerRefused('conversation_changed');
  await audit(ctx, updated, 'acknowledged');
  return { id: updated.id, version: updated.version };
});

export const conversations = defineQuery('career.conversations', async (ctx, input: { relationshipId: Id }) => {
  const anchor = await activeAnchor(ctx, input.relationshipId);
  const actor = await linkedPersonOf(ctx);
  const lens = await careerLens(ctx, anchor.personId, anchor.relationshipId);
  const rows = async (participating: boolean) => readWithAccess(ctx, {
    capability: participating ? careerSelf : lens.capability, subjectKind: conversationKind, tables: c,
    subject: { person: c.personId, relationship: c.relationshipId, legalEntity: c.legalEntityId, record: c.id },
    async query({ where, select }) {
      const participant = actor ? or(eq(c.personId, actor), eq(c.counterpartId, actor)) : sql`false`;
      const shared = lens.audience === 'manager' && lens.manager ? eq(c.shareWithManager, lens.manager) : eq(c.shareWithHR, true);
      return ctx.tx.select({ id: c.id, date: c.date, role: c.role, counterpartId: c.counterpartId, summaryAuthorId: c.summaryAuthorId, state: c.state, topics: c.topics,
        summary: c.summary, acknowledgedOn: c.acknowledgedOn, comment: c.comment, nextSteps: c.nextSteps, version: c.version, ...select }).from(c)
        .where(and(where, inOrganization(ctx, c), eq(c.relationshipId, anchor.relationshipId), participating ? participant : and(sql`not (${participant})`, eq(c.state, 'held'), shared)))
        .orderBy(desc(c.date), desc(c.id)).limit(100);
    },
  });
  const own = actor && ctx.can(careerSelf) ? await rows(true) : [];
  const shared = lens.audience !== 'self' && ctx.can(lens.capability) ? await rows(false) : [];
  return Promise.all([...own, ...shared].filter(row => row.date).map(async (row) => {
    const [note] = actor && own.includes(row)
      ? await ctx.tx.select({ note: n.note }).from(n)
          .where(and(inOrganization(ctx, n), eq(n.conversationId, row.id), eq(n.authorId, actor)))
      : [];
    return { ...row, privateNote: note?.note ?? null, canEdit: own.includes(row) && row.state !== 'cancelled', canAcknowledge: !!actor && own.includes(row) && !!row.summaryAuthorId && row.summaryAuthorId !== actor && !row.acknowledgedOn };
  }));
});
