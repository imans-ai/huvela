/**
 * "While I am away": an approver names, for a period, one Substitute for every Request Type. It is
 * the approver's own Substitute for all types, stored as one; there is no second record. It covers
 * the approval seats of the approver and nothing else: not the team's data, not starting requests,
 * not the approver's own requests (those are decided by the approver's own approvers, never by the
 * person who stands in for them).
 *
 * - `setAway`: the actor's linked Person is the approver. Refused when the Substitute is the actor,
 *   is unknown, or reports to the actor (directly or down to five levels, as the line-manager
 *   rules reach) today or on the first day of the period; refused when an away period is already
 *   scheduled or in force (end it first). The Substitute and the actor's own line manager are told.
 * - `endAway`: ends the scheduled or in-force away period (send the version last read).
 * - `myAway`: the scheduled or in-force away period of the actor, or none.
 */
import { and, asc, eq, gte, isNull } from 'drizzle-orm';
import { linkedPersonOf } from '../access';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import { defineNotificationType, emit } from '../notifications';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { refuse } from './engine';
import { approvalsToday, approverSubstituteKind } from './kinds';
import { approverSubstitute } from './schema';
import { type SubstituteView, endSubstitute, insertSubstitute } from './substitutes';

const INBOX_PAGE = '/huvela/inbox';
/** How far down a reporting line a Substitute is refused: the deepest level an approver rule reaches. */
const REPORT_DEPTH = 5;

/** One away period: the Substitute and the dates. It covers every Request Type. */
export interface AwayView {
  readonly id: Id;
  readonly substitutePersonId: Id;
  readonly substituteName: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly reason: string | null;
  /** `scheduled` before the first day, `in_force` from it to the last. */
  readonly state: 'scheduled' | 'in_force';
  readonly version: number;
}

/** What `myAway` answers: the away period, or `null` when none is scheduled or in force. */
export interface MyAwayView {
  readonly away: AwayView | null;
}

export interface AwayInput {
  readonly substitutePersonId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly reason?: string | null;
}

const copy = (name: string) => ({
  labelKey: `huvela.approvals.notifications.${name}.label`,
  titleKey: `huvela.approvals.notifications.${name}.title`,
  bodyKey: `huvela.approvals.notifications.${name}.body`,
  descriptionKey: `huvela.approvals.notifications.${name}.description`,
});

/** To the Substitute: you decide someone's approvals from a date to a date. */
export const awaySubstituteType = defineNotificationType({
  key: 'approvals.away_substitute',
  ...copy('away_substitute'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { approver: 'directory', startsOn: null, endsOn: null },
  link: () => INBOX_PAGE,
});

/** To the absent approver's own line manager: who decides their approvals while they are away. */
export const awayManagerType = defineNotificationType({
  key: 'approvals.away_manager',
  ...copy('away_manager'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { approver: 'directory', substitute: 'directory', startsOn: null, endsOn: null },
});

type SubstituteRow = typeof approverSubstitute.$inferSelect;

/** The actor's own Substitute for every Request Type that is not ended and not over. */
async function openAway(ctx: OperationContext, personId: Id): Promise<SubstituteRow | null> {
  const [row] = await ctx.tx.select().from(approverSubstitute)
    .where(and(
      eq(approverSubstitute.organizationId, ctx.organization.id),
      eq(approverSubstitute.approverPersonId, personId),
      isNull(approverSubstitute.requestTypes),
      isNull(approverSubstitute.endedAt),
      gte(approverSubstitute.to, approvalsToday(ctx)),
    ))
    .orderBy(asc(approverSubstitute.from))
    .limit(1);
  return row ?? null;
}

async function viewOf(ctx: OperationContext, row: SubstituteRow): Promise<AwayView> {
  const names = await people(ctx).displayNames(ctx, { personIds: [row.substitutePersonId], purpose: 'everyday' });
  return {
    id: row.id,
    substitutePersonId: row.substitutePersonId,
    substituteName: names.get(row.substitutePersonId) ?? null,
    from: row.from,
    to: row.to,
    reason: row.reason,
    state: approvalsToday(ctx) < row.from ? 'scheduled' : 'in_force',
    version: row.version,
  };
}

/** Whether any relationship of `substitute` reports to a relationship of `approver` on one of the dates. */
async function reportsTo(ctx: OperationContext, input: { approverPersonId: Id; substitutePersonId: Id; dates: readonly LocalDate[] }): Promise<boolean> {
  const port = people(ctx);
  for (const on of input.dates) {
    const own = await port.relationshipsOf(ctx, { personId: input.approverPersonId, on });
    if (own.length === 0) continue;
    const theirs = new Set((await port.relationshipsOf(ctx, { personId: input.substitutePersonId, on })).map(item => item.relationshipId));
    if (theirs.size === 0) continue;
    for (const relationship of own) {
      const reports = await port.reports(ctx, { managerRelationshipId: relationship.relationshipId, on, depth: REPORT_DEPTH });
      if (reports.some(id => theirs.has(id))) return true;
    }
  }
  return false;
}

/** The Persons who are the approver's line manager on a date, through each of their relationships. */
async function managersOf(ctx: OperationContext, personId: Id, on: LocalDate): Promise<Id[]> {
  const port = people(ctx);
  const found = new Set<Id>();
  for (const relationship of await port.relationshipsOf(ctx, { personId, on })) {
    const manager = await port.managerOf(ctx, { relationshipId: relationship.relationshipId, on });
    if (!manager.relationshipId) continue;
    const facts = await port.employment(ctx, { relationshipId: manager.relationshipId });
    if (facts && facts.personId !== personId) found.add(facts.personId);
  }
  return [...found];
}

/**
 * Tells the Substitute and the approver's own line manager (not the Substitute twice). A Person the
 * people port does not name yet (the demo load before the people area's seed) is told nothing.
 */
async function tellAbout(ctx: CommandContext, input: { id: Id; approverPersonId: Id; substitutePersonId: Id; from: LocalDate; to: LocalDate; first: LocalDate; names: ReadonlyMap<Id, string> }): Promise<void> {
  const approver = input.names.get(input.approverPersonId);
  const substitute = input.names.get(input.substitutePersonId);
  if (!approver || !substitute) return;
  const subject = { kind: approverSubstituteKind, id: input.id };
  await emit(ctx, {
    type: awaySubstituteType,
    recipients: [{ personId: input.substitutePersonId }],
    subject,
    params: { approver, startsOn: input.from, endsOn: input.to },
    key: `away:${input.id}:substitute`,
  });
  const managers = (await managersOf(ctx, input.approverPersonId, input.first)).filter(id => id !== input.substitutePersonId);
  if (managers.length === 0) return;
  await emit(ctx, {
    type: awayManagerType,
    recipients: managers.map(personId => ({ personId })),
    subject,
    params: { approver, substitute, startsOn: input.from, endsOn: input.to },
    key: `away:${input.id}:manager`,
  });
}

/**
 * The away period itself, once the approver is settled and the Substitute is known: for `setAway`
 * and the demo seed (which may run before the people area's seed). Checks the reporting line,
 * stores it as a Substitute for every Request Type and tells those concerned.
 */
export async function insertAway(ctx: CommandContext, input: AwayInput & { approverPersonId: Id; id?: Id }): Promise<AwayView> {
  const { approverPersonId, substitutePersonId } = input;
  if (approverPersonId === substitutePersonId) throw refuse('invalid_input', 'own_substitute', 'substitutePersonId');
  const names = await people(ctx).displayNames(ctx, { personIds: [approverPersonId, substitutePersonId], purpose: 'everyday' });
  if (await openAway(ctx, approverPersonId)) throw refuse('domain_rule_violated', 'away_already_set');
  const today = approvalsToday(ctx);
  const first = input.from > today ? input.from : today;
  const dates = first === today ? [today] : [today, first];
  if (await reportsTo(ctx, { approverPersonId, substitutePersonId, dates })) throw refuse('invalid_input', 'substitute_is_report', 'substitutePersonId');

  const view = await insertSubstitute(ctx, { ...(input.id ? { id: input.id } : {}), approverPersonId, substitutePersonId, from: input.from, to: input.to, requestTypes: null, reason: input.reason ?? null });
  await tellAbout(ctx, { id: view.id, approverPersonId, substitutePersonId, from: input.from, to: input.to, first, names });
  return {
    id: view.id,
    substitutePersonId: view.substitutePersonId,
    substituteName: view.substituteName,
    from: view.from,
    to: view.to,
    reason: view.reason,
    state: view.state === 'scheduled' ? 'scheduled' : 'in_force',
    version: view.version,
  };
}

async function me(ctx: OperationContext): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw refuse('domain_rule_violated', 'not_linked');
  return personId;
}

/** Names one Substitute for every Request Type while the actor is away. */
export const setAway = defineCommand('approvals.setAway', async (ctx, input: AwayInput): Promise<AwayView> => {
  const approverPersonId = await me(ctx);
  const known = await people(ctx).displayNames(ctx, { personIds: [input.substitutePersonId], purpose: 'everyday' });
  if (!known.has(input.substitutePersonId)) throw refuse('invalid_input', 'unknown_person', 'substitutePersonId');
  return insertAway(ctx, { ...input, approverPersonId });
});

/** Ends the actor's scheduled or in-force away period (send the version last read); answers the ended Substitute. */
export const endAway = defineCommand('approvals.endAway', async (ctx, _input: Record<string, never>): Promise<SubstituteView> => {
  const row = await openAway(ctx, await me(ctx));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'approver_substitute' }, message: 'approvals: no away period' });
  ctx.expectVersion(row.version);
  return endSubstitute(ctx, { id: row.id });
});

/** The actor's scheduled or in-force away period, or none. */
export const myAway = defineQuery('approvals.myAway', async (ctx, _input: Record<string, never>): Promise<MyAwayView> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { away: null };
  const row = await openAway(ctx, personId);
  return { away: row ? await viewOf(ctx, row) : null };
});
