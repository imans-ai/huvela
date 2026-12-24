import { and, eq, isNull } from 'drizzle-orm';
import { linkedUserOf, profileHolders } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand, withActor } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { cancelChecklist, openChecklist, taskDetail } from '../../../kernel/tasks';
import { findDesk } from '../desk/desks';
import { servicesToday } from '../offer/kinds';
import { auditSubject, loadRequest, postMessage, updateRequest, writeEvent } from './common';
import { messageBody } from './domain/lifecycle';
import { refuse } from './errors';
import { reached } from './handling';
import { managedBy } from './keys';
import { HANDLING_KEY, opinionKind } from './kinds';
import { refreshLevels } from './level-work';
import { type RequestRow, servicesOpinionRequest } from './schema';

export async function requestOpinion(ctx: CommandContext, row: RequestRow, actor: Id | null, personId: Id, question: string, id = newId()) {
  if (row.restricted) throw refuse('domain_rule_violated', 'restricted_opinion');
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'not_in_this_state');
  const checked = messageBody(question);
  if ('problem' in checked) throw refuse('invalid_input', checked.problem, ['question']);
  const desk = await findDesk(ctx, row.deskId);
  const on = servicesToday(ctx);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
  const userId = await linkedUserOf(ctx, personId);
  const parties = [actor, row.requesterPersonId, row.subjectPersonId, row.dataSubjectPersonId];
  if (!userId || relationships.length === 0 || parties.includes(personId)
    || desk.memberPersonIds?.includes(personId) || desk.leadPersonIds.includes(personId)
    || (await managedBy(ctx, relationships.map(item => item.relationshipId), [row], on)).has(row.id)) {
    throw refuse('domain_rule_violated', 'ineligible_opinion_assignee', ['personId']);
  }
  for (const profile of desk.profileKeys) {
    const holders = await profileHolders(ctx, { profile, subjects: [{ legalEntityId: row.legalEntityId, relationshipId: row.dataSubjectRelationshipId }] });
    if (desk.memberPersonIds === null && holders.some(holder => holder.personId === personId || holder.userId === userId)) {
      throw refuse('domain_rule_violated', 'ineligible_opinion_assignee', ['personId']);
    }
  }
  const owner = { kind: 'person', personId } as const;
  const list = await openChecklist(ctx, {
    id,
    definition: {
      key: 'services.opinion', name: 'Opinion request', nameKey: `${HANDLING_KEY}.opinion`, fallback: owner,
      items: [{ key: 'opinion', title: 'Opinion request', titleKey: `${HANDLING_KEY}.opinion`, description: checked.body, owner, evidence: { kind: 'confirmation' } }],
    },
    origin: { area: 'services', ref: id }, anchors: { requested: on },
    // Do not anchor the Checklist to the Service Request or any of its parties.
    subject: { kind: opinionKind, id },
  });
  const taskId = list.tasks[0]!.taskId;
  await ctx.tx.insert(servicesOpinionRequest).values({ id, organizationId: ctx.organization.id, requestId: row.id, taskId, askedPersonId: personId });
  await recordAuditEvent(ctx, { action: 'services.opinion.requested', subject: auditSubject(row), changes: [{ table: servicesOpinionRequest, id, fields: [servicesOpinionRequest.requestId, servicesOpinionRequest.taskId, servicesOpinionRequest.askedPersonId] }] });
  const updated = await updateRequest(ctx, row, { state: 'on_hold', holdReason: 'opinion', newMessage: false }, { action: 'services.request.opinion_requested', fields: ['state', 'holdReason'] });
  await writeEvent(ctx, { requestId: row.id, kind: 'held', actorPersonId: actor, fromState: row.state, toState: updated.state, holdReason: 'opinion' });
  await refreshLevels(ctx, updated);
  return { id: row.id, state: updated.state, version: updated.version, taskId };
}

export const askOpinion = defineCommand('services.askOpinion', async (ctx, input: { id: Id; personId: Id; question: string }) => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  return requestOpinion(ctx, row, actor, input.personId, input.question);
});

export async function finishOpinion(ctx: CommandContext, id: Id, taskId: Id) {
  const [opinion] = await ctx.tx.select().from(servicesOpinionRequest).where(and(
    eq(servicesOpinionRequest.organizationId, ctx.organization.id), eq(servicesOpinionRequest.id, id), eq(servicesOpinionRequest.taskId, taskId),
  ));
  if (!opinion || opinion.answeredAt !== null) return;
  const row = await loadRequest(ctx, opinion.requestId, { lock: true });
  if (row.state !== 'on_hold' || row.holdReason !== 'opinion') return;
  const userId = await linkedUserOf(ctx, opinion.askedPersonId);
  if (!userId) return;
  // Read only the evidence of the one Task that the registered completion event identifies.
  const task = await taskDetail(withActor(ctx, { kind: 'user', userId, name: 'Opinion assignee' }, ['huvela.tasks.use']), { taskId });
  const evidence = task.evidence;
  if (task.state !== 'done' || evidence?.kind !== 'confirmation') return;
  const at = ctx.clock.now();
  const [answered] = await ctx.tx.update(servicesOpinionRequest).set({ answeredAt: at }).where(and(
    eq(servicesOpinionRequest.organizationId, ctx.organization.id), eq(servicesOpinionRequest.id, opinion.id), isNull(servicesOpinionRequest.answeredAt),
  )).returning({ id: servicesOpinionRequest.id });
  if (!answered) return;
  const note = evidence.note?.trim();
  const { message } = await postMessage(ctx, row, { kind: 'internal_note', authorKind: note ? 'agent' : 'system', authorPersonId: opinion.askedPersonId, body: note || `${HANDLING_KEY}.opinion_completed` });
  const updated = await updateRequest(ctx, row, { state: 'open', holdReason: null }, { action: 'services.request.opinion_answered', fields: ['state', 'holdReason'], messageId: message.id });
  await recordAuditEvent(ctx, { action: 'services.opinion.answered', subject: auditSubject(row), changes: [{ table: servicesOpinionRequest, id, fields: [servicesOpinionRequest.answeredAt] }] });
  await writeEvent(ctx, { requestId: row.id, kind: 'opinion_answered', actorPersonId: opinion.askedPersonId, fromState: row.state, toState: updated.state, messageId: message.id });
  await refreshLevels(ctx, updated);
}

export async function cancelOpinion(ctx: CommandContext, row: RequestRow) {
  const [opinion] = await ctx.tx.select({ id: servicesOpinionRequest.id }).from(servicesOpinionRequest).where(and(
    eq(servicesOpinionRequest.organizationId, ctx.organization.id), eq(servicesOpinionRequest.requestId, row.id), isNull(servicesOpinionRequest.answeredAt),
  ));
  if (!opinion) return;
  try {
    await cancelChecklist(ctx, { listId: opinion.id, reason: 'services.request.cancelled' });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'domain_rule_violated') || !error.details || typeof error.details !== 'object' || !('rule' in error.details) || error.details.rule !== 'tasks.list_not_open') throw error;
  }
}
