/**
 * Who works on a Service Request. A request arrives unassigned; assignment is a fact, never a
 * state, and nothing assigns or moves a request by itself (no round robin).
 *
 * - `claim(ctx, { id })`: a Desk Agent who reads it (both keys, no conflict) takes an unassigned
 *   request. Taking one someone else holds is a Desk Lead's assignment.
 * - `assign(ctx, { id, personId })`: a Desk Lead of the request's Desk gives it to a Person who could
 *   read it as an agent (`personId: null` leaves it unassigned). The lead acts on the request's
 *   metadata: a lead who cannot read it (a routing gap, a conflict) may still assign it, and
 *   learns nothing of its content.
 *
 * Both take the request's version, record an `assigned` event and an audit event, and clear the
 * routing-gap flag once someone holds the request.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { findDesk } from '../desk/desks';
import { SERVICES_HANDLE } from '../desk/kinds';
import { refuseWork } from '../desk/worklist-errors';
import { loadRequest, updateRequest, writeEvent } from './common';
import { may } from './domain/lifecycle';
import { noPermission, notFound } from './errors';
import type { RequestResult } from './handling';
import { agentReach, eligibleAgents } from './keys';
import type { RequestRow } from './schema';

const resultOf = (row: RequestRow): RequestResult => ({ id: row.id, state: row.state, version: row.version });

/** Gives the request to `personId` (or nobody), as `actor`, recording how. */
export async function writeAssignment(ctx: CommandContext, row: RequestRow, input: { personId: Id | null; actor: Id | null; by: 'claim' | 'lead' }): Promise<RequestRow> {
  if (!may('assign', row.state)) throw refuseWork('domain_rule_violated', 'not_in_this_state', null, { state: row.state });
  const updated = await updateRequest(ctx, row, { assigneePersonId: input.personId, ...(input.personId ? { uncovered: false } : {}) }, {
    action: input.by === 'claim' ? 'services.request.claimed' : 'services.request.assigned',
    fields: ['assigneePersonId', 'uncovered'],
  });
  await writeEvent(ctx, {
    requestId: row.id,
    kind: 'assigned',
    actorPersonId: input.actor,
    fromState: row.state,
    toState: row.state,
    detail: { by: input.by, assigned: input.personId !== null },
  });
  return updated;
}

/** Takes an unassigned request the viewer reads as a Desk Agent. */
export const claim = defineCommand('services.claim', async (ctx, input: { id: Id }): Promise<RequestResult> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const row = await loadRequest(ctx, input.id, { lock: true });
  if (!(await agentReach(ctx, [row])).has(row.id)) throw notFound();
  ctx.expectVersion(row.version);
  const me = await linkedPersonOf(ctx);
  if (me === null) throw refuseWork('domain_rule_violated', 'no_linked_person');
  if (row.assigneePersonId === me) throw refuseWork('domain_rule_violated', 'already_yours');
  if (row.assigneePersonId !== null) throw refuseWork('domain_rule_violated', 'already_assigned');
  return resultOf(await writeAssignment(ctx, row, { personId: me, actor: me, by: 'claim' }));
});

/** A Desk Lead gives a request to one of the Desk's agents who could read it, or leaves it unassigned. */
export const assign = defineCommand('services.assign', async (ctx, input: { id: Id; personId: Id | null }): Promise<RequestResult> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const row = await loadRequest(ctx, input.id, { lock: true });
  const desk = await findDesk(ctx, row.deskId);
  const me = await linkedPersonOf(ctx);
  const lead = me !== null && desk.leadPersonIds.includes(me);
  if (!lead) {
    // Not a lead of this Desk: a request they cannot read does not exist for them.
    if (!(await agentReach(ctx, [row])).has(row.id)) throw notFound();
    throw refuseWork('domain_rule_violated', 'lead_only');
  }
  ctx.expectVersion(row.version);
  if (input.personId === row.assigneePersonId) throw refuseWork('domain_rule_violated', 'no_change', ['personId']);
  if (input.personId !== null && !(await eligibleAgents(ctx, row, desk)).some(agent => agent.personId === input.personId)) {
    throw refuseWork('domain_rule_violated', 'assignee_cannot_read', ['personId']);
  }
  return resultOf(await writeAssignment(ctx, row, { personId: input.personId, actor: me, by: 'lead' }));
});
