/**
 * The life of a Development Plan: drafted by the Person (active at once, their manager told) or by
 * their manager (a draft the Person accepts, an Inbox item; for a Person without a user account the
 * manager activates it, labelled "not seen by" them); at most one active and one draft per Person;
 * completed or cancelled by either. The plan travels with the Person: when the relationship it is
 * placed under ends it moves to another in force, and when the last one ends the live plans are
 * cancelled (`relationship_ended`). No Approval Case, never created automatically.
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { linkedPersonOf, linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE, requirePermission } from '../templates/common';
import { type Side, authorizeSide, managerPersonOf, reachForWrite, relationshipsInForce } from './access';
import { type PlanRow, TITLE_LIMIT, developmentToday, planKind, planSubject, refuse, textOf } from './common';
import { type CancelReason, type Drafter, startsAs } from './domain/plans';
import { type ObjectiveInput, insertObjective } from './items';
import { developmentActionKind } from './ports';
import { performanceDevelopmentAction, performanceDevelopmentPlan } from './schema';
import { startedType, toAcceptType } from './signals';

const p = performanceDevelopmentPlan;
const a = performanceDevelopmentAction;

export interface PlanChanged {
  readonly id: Id;
  readonly state: PlanRow['state'];
  readonly version: number;
}

const changed = (row: PlanRow): PlanChanged => ({ id: row.id, state: row.state, version: row.version });

/** A Person's display name, for a notification. */
async function nameOf(ctx: CommandContext, personId: Id): Promise<string> {
  return (await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' })).get(personId) ?? '—';
}

/** The live plan of a Person in a state, if any. */
async function liveOf(ctx: CommandContext, personId: Id, state: 'draft' | 'active'): Promise<PlanRow | null> {
  const [row] = await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), eq(p.personId, personId), eq(p.state, state)));
  return row ?? null;
}

/** Tells the Person's manager today that the Person's plan is active. */
async function tellManager(ctx: CommandContext, row: PlanRow): Promise<void> {
  const managerId = await managerPersonOf(ctx, row.relationshipId);
  if (managerId === null || managerId === row.personId || !(await linkedUserOf(ctx, managerId))) return;
  await emit(ctx, {
    type: startedType,
    recipients: [{ personId: managerId }],
    subject: { kind: planKind, id: row.id, personId: row.personId },
    params: { person: await nameOf(ctx, row.personId) },
    key: `performance.development_plan_started:${row.id}`,
  });
}

export interface DraftPlanInput {
  /** The Person the plan is for; none: the viewer's own. */
  readonly personId?: Id | null;
  readonly title: string;
  readonly targetOn?: LocalDate | null;
  /** Objectives to start with (a proposal from gaps, once confirmed). */
  readonly objectives?: readonly ObjectiveInput[] | null;
}

/** Who drafts for the Person, and the relationship in force the plan is placed under. */
async function drafting(ctx: CommandContext, actorPersonId: Id, personId: Id): Promise<{ side: Side; relationshipId: Id; legalEntityId: Id }> {
  const relationships = await relationshipsInForce(ctx, personId);
  if (relationships.length === 0) throw refuse('domain_rule_violated', 'no_relationship_in_force', ['personId']);
  if (personId === actorPersonId) return { side: 'person', relationshipId: relationships[0]!.relationshipId, legalEntityId: relationships[0]!.legalEntityId };
  for (const relationship of relationships) {
    if (await managerPersonOf(ctx, relationship.relationshipId) === actorPersonId) {
      return { side: 'manager', relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId };
    }
  }
  throw refuse('no_access', 'not_manager', ['personId']);
}

/**
 * Drafts a Development Plan. The Person's own plan is active at once and their manager is told; a
 * plan their manager drafts is a draft the Person accepts. At most one active and one draft plan.
 */
export const draftPlan = defineCommand('performance.draftPlan', async (ctx, input: DraftPlanInput): Promise<PlanChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const actorPersonId = await linkedPersonOf(ctx);
  if (actorPersonId === null) throw refuse('no_access', 'not_linked');
  const personId = input.personId ?? actorPersonId;
  const title = textOf(input.title, 'title', TITLE_LIMIT, { required: true })!;
  const placed = await drafting(ctx, actorPersonId, personId);
  await authorizeSide(ctx, { personId, relationshipId: placed.relationshipId, legalEntityId: placed.legalEntityId }, placed.side);
  const drafter: Drafter = placed.side;
  const state = startsAs(drafter);
  if (await liveOf(ctx, personId, state === 'active' ? 'active' : 'draft')) {
    throw refuse('domain_rule_violated', state === 'active' ? 'active_plan_exists' : 'draft_exists');
  }
  if (input.targetOn && LocalDate.compare(input.targetOn, developmentToday(ctx)) < 0) throw refuse('invalid_input', 'target_in_past', ['targetOn']);
  const now = ctx.clock.now();
  const id = newId();
  const [row] = await ctx.tx.insert(p).values({
    id,
    organizationId: ctx.organization.id,
    personId,
    relationshipId: placed.relationshipId,
    legalEntityId: placed.legalEntityId,
    title,
    targetOn: input.targetOn ?? null,
    state,
    draftedBy: drafter,
    draftedByPersonId: actorPersonId,
    activatedAt: state === 'active' ? now : null,
    updatedAt: now,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.development_plan.drafted',
    subject: planSubject(row!),
    changes: [{ table: p, id, fields: [p.title, p.targetOn, p.state, p.draftedBy] }],
  });
  for (const [index, objective] of (input.objectives ?? []).entries()) await insertObjective(ctx, row!, objective, index);
  if (state === 'active') await tellManager(ctx, row!);
  else if (await linkedUserOf(ctx, personId)) {
    await emit(ctx, {
      type: toAcceptType,
      recipients: [{ personId }],
      subject: { kind: planKind, id, personId },
      params: { manager: await nameOf(ctx, actorPersonId) },
      key: `performance.development_plan_to_accept:${id}`,
    });
  }
  return changed(row!);
});

async function setState(ctx: CommandContext, row: PlanRow, values: Partial<typeof p.$inferInsert>, action: string, reason?: string): Promise<PlanRow> {
  const [updated] = await ctx.tx.update(p)
    .set({ ...values, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(p.organizationId, ctx.organization.id), eq(p.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action,
    subject: planSubject(row),
    ...(reason ? { reason } : {}),
    changes: [{ table: p, id: row.id, fields: [{ column: p.state, from: row.state, to: updated!.state }] }],
  });
  return updated!;
}

/** The Person accepts the plan their manager drafted; it becomes their active plan. */
export const acceptPlan = defineCommand('performance.acceptPlan', async (ctx, input: { planId: Id }): Promise<PlanChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, side } = await reachForWrite(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (side !== 'person') throw refuse('domain_rule_violated', 'person_accepts');
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'not_a_draft');
  if (await liveOf(ctx, row.personId, 'active')) throw refuse('domain_rule_violated', 'active_plan_exists');
  const now = ctx.clock.now();
  const updated = await setState(ctx, row, { state: 'active', acceptedAt: now, activatedAt: now }, 'performance.development_plan.accepted');
  await tellManager(ctx, updated);
  return changed(updated);
});

/**
 * The manager activates the plan they drafted for a Person without a user account, who cannot
 * accept it; it is labelled "not seen by" the Person. A Person who can sign in accepts it themself.
 */
export const activatePlan = defineCommand('performance.activatePlan', async (ctx, input: { planId: Id }): Promise<PlanChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, side } = await reachForWrite(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (side !== 'manager' || row.draftedBy !== 'manager') throw refuse('domain_rule_violated', 'manager_activates');
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'not_a_draft');
  if (await linkedUserOf(ctx, row.personId)) throw refuse('domain_rule_violated', 'person_accepts');
  if (await liveOf(ctx, row.personId, 'active')) throw refuse('domain_rule_violated', 'active_plan_exists');
  return changed(await setState(ctx, row, { state: 'active', activatedAt: ctx.clock.now(), notSeenByPerson: true }, 'performance.development_plan.activated'));
});

/** The Person or their manager completes the active plan. */
export const completePlan = defineCommand('performance.completePlan', async (ctx, input: { planId: Id }): Promise<PlanChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row } = await reachForWrite(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'plan_not_active');
  return changed(await setState(ctx, row, { state: 'completed', closedOn: developmentToday(ctx) }, 'performance.development_plan.completed'));
});

/** Tells each contributed kind that its open actions of a plan are withdrawn (inside the cancelling command). */
async function withdrawContributed(ctx: CommandContext, row: PlanRow): Promise<void> {
  const open = await ctx.tx.select().from(a)
    .where(and(eq(a.organizationId, ctx.organization.id), eq(a.planId, row.id), notInArray(a.state, ['done', 'cancelled'])));
  for (const action of open) {
    const kind = developmentActionKind(action.kind);
    if (kind?.withdrawn && action.externalRef) await kind.withdrawn(ctx, { personId: row.personId, ref: action.externalRef, actionId: action.id });
  }
}

async function cancel(ctx: CommandContext, row: PlanRow, reason: CancelReason, why?: string): Promise<PlanRow> {
  await withdrawContributed(ctx, row);
  return setState(ctx, row, { state: 'cancelled', closedOn: developmentToday(ctx), cancelReason: reason }, 'performance.development_plan.cancelled', why);
}

/** The Person or their manager cancels a draft or the active plan; contributed actions are withdrawn. */
export const cancelPlan = defineCommand('performance.cancelPlan', async (ctx, input: { planId: Id }): Promise<PlanChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, side } = await reachForWrite(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (row.state !== 'draft' && row.state !== 'active') throw refuse('domain_rule_violated', 'plan_closed');
  return changed(await cancel(ctx, row, side === 'person' ? 'cancelled_by_person' : 'cancelled_by_manager'));
});

export interface PlacementReport {
  readonly moved: readonly Id[];
  readonly cancelled: readonly Id[];
}

/**
 * The plan travels with the Person: each live plan whose relationship is no longer in force moves
 * to one that is, and when none is left it is cancelled (`relationship_ended`). Idempotent; run by
 * due work on the day a relationship starts or the day after one ends.
 */
export async function reconcilePlacement(ctx: CommandContext, input: { personId: Id }): Promise<PlacementReport> {
  const live = await ctx.tx.select().from(p)
    .where(and(eq(p.organizationId, ctx.organization.id), eq(p.personId, input.personId), inArray(p.state, ['draft', 'active'])))
    .for('update');
  if (live.length === 0) return { moved: [], cancelled: [] };
  const inForce = await relationshipsInForce(ctx, input.personId);
  const moved: Id[] = [];
  const cancelled: Id[] = [];
  for (const row of live) {
    if (inForce.some(item => item.relationshipId === row.relationshipId)) continue;
    const next = inForce[0];
    if (!next) {
      await cancel(ctx, row, 'relationship_ended', 'The last relationship ended');
      cancelled.push(row.id);
      continue;
    }
    await ctx.tx.update(p)
      .set({ relationshipId: next.relationshipId, legalEntityId: next.legalEntityId, updatedAt: ctx.clock.now(), version: row.version + 1 })
      .where(and(eq(p.organizationId, ctx.organization.id), eq(p.id, row.id)));
    await recordAuditEvent(ctx, {
      action: 'performance.development_plan.moved',
      subject: planSubject({ ...row, relationshipId: next.relationshipId, legalEntityId: next.legalEntityId }),
      reason: 'The relationship the plan was placed under ended',
      changes: [{ table: p, id: row.id, fields: [{ column: p.relationshipId, from: row.relationshipId, to: next.relationshipId }, p.legalEntityId] }],
    });
    moved.push(row.id);
  }
  return { moved, cancelled };
}
