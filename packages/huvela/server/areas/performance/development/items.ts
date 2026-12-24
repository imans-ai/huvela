/**
 * The content of a Development Plan: objectives (a competency with a target level, a free text, or
 * a reference of a registered kind) and actions (a shipped or contributed kind, an owner, a due
 * date), and the progress recorded on an action. While a manager's draft waits for acceptance only
 * the manager edits it; an active plan is edited by the Person and their manager today. Progress is
 * recorded on an active plan by the Person, their manager or the named mentor of the action; the
 * status of a contributed kind is derived, so only cancelling it is recorded by hand.
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, eq, max } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { catalogue, scaleVersion } from '../../competencies';
import { performanceReview } from '../cycles/schema';
import { performanceResultVersion } from '../reviews/schema';
import { PERFORMANCE_PARTICIPATE, requirePermission } from '../templates/common';
import { authorizeSide, mentorActions, reachForWrite, reachPlan, relationshipsInForce } from './access';
import { type ActionRow, type ObjectiveRow, type PlanRow, TEXT_LIMIT, TITLE_LIMIT, actionKind, developmentToday, linkOf, notFound, planSubject, refuse, textOf } from './common';
import {
  ACTION_STATES, ACTION_TAGS, type ActionState, type ActionTag, OBJECTIVE_KINDS, OBJECTIVE_STATES, OWNER_KINDS, type ObjectiveKind, type ObjectiveState, type OwnerKind, isShippedKind,
  mayEdit,
} from './domain/plans';
import { developmentActionKind, objectiveReferenceKind } from './ports';
import { performanceDevelopmentAction, performanceDevelopmentObjective } from './schema';

const o = performanceDevelopmentObjective;
const a = performanceDevelopmentAction;

export interface ObjectiveInput {
  readonly kind: ObjectiveKind;
  readonly competencyId?: Id | null;
  readonly targetLevel?: number | null;
  readonly referenceKind?: string | null;
  readonly referenceId?: string | null;
  readonly text?: string | null;
  /** The released result version a proposal from gaps named. */
  readonly sourceResultVersionId?: Id | null;
}

export interface SaveObjectiveInput extends Partial<ObjectiveInput> {
  readonly planId: Id;
  readonly objectiveId?: Id | null;
  readonly state?: ObjectiveState | null;
}

export interface ItemChanged {
  readonly id: Id;
  readonly version: number;
}

function oneOf<T extends string>(values: readonly T[], value: unknown, field: string): T {
  if (typeof value === 'string' && (values as readonly string[]).includes(value)) return value as T;
  throw refuse('invalid_input', `unknown_${field}`, [field]);
}

/** The checked fields of a new objective, by kind. */
async function objectiveFields(ctx: CommandContext, plan: PlanRow, input: ObjectiveInput) {
  const kind = oneOf(OBJECTIVE_KINDS, input.kind, 'kind');
  const text = textOf(input.text, 'text', TEXT_LIMIT, { required: kind === 'text' });
  if (kind === 'competency') {
    const entry = (await catalogue(ctx, {})).find(item => item.id === input.competencyId);
    if (!entry) throw refuse('invalid_input', 'unknown_competency', ['competencyId']);
    const levels = (await scaleVersion(ctx, { id: entry.scaleVersionId })).levels.length;
    const target = input.targetLevel;
    if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > levels) throw refuse('invalid_input', 'target_level', ['targetLevel'], { max: levels });
    const source = input.sourceResultVersionId ?? null;
    if (source !== null) {
      const [found] = await ctx.tx.select({ personId: performanceReview.personId }).from(performanceResultVersion)
        .innerJoin(performanceReview, and(eq(performanceReview.organizationId, performanceResultVersion.organizationId), eq(performanceReview.id, performanceResultVersion.reviewId)))
        .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.id, source)));
      if (found?.personId !== plan.personId) throw refuse('invalid_input', 'unknown_source', ['sourceResultVersionId']);
    }
    return { kind, competencyId: entry.id, targetLevel: target, referenceKind: null, referenceId: null, text, sourceResultVersionId: source };
  }
  if (input.sourceResultVersionId) throw refuse('invalid_input', 'unknown_source', ['sourceResultVersionId']);
  if (kind === 'reference') {
    const referenceKind = typeof input.referenceKind === 'string' ? input.referenceKind : '';
    if (!objectiveReferenceKind(referenceKind)) throw refuse('invalid_input', 'unknown_reference_kind', ['referenceKind']);
    const referenceId = textOf(input.referenceId, 'referenceId', TITLE_LIMIT, { required: true });
    return { kind, competencyId: null, targetLevel: null, referenceKind, referenceId, text, sourceResultVersionId: null };
  }
  return { kind, competencyId: null, targetLevel: null, referenceKind: null, referenceId: null, text, sourceResultVersionId: null };
}

/** Writes a new objective of a plan and its audit event (also `draftPlan`'s starting objectives). */
export async function insertObjective(ctx: CommandContext, plan: PlanRow, input: ObjectiveInput, position: number): Promise<ObjectiveRow> {
  const fields = await objectiveFields(ctx, plan, input);
  const id = newId();
  const [row] = await ctx.tx.insert(o).values({ id, organizationId: ctx.organization.id, planId: plan.id, ...fields, position, updatedAt: ctx.clock.now() }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.development_objective.added',
    subject: planSubject(plan),
    changes: [{ table: o, id, fields: [o.kind, o.competencyId, o.targetLevel, o.referenceKind, o.text, o.sourceResultVersionId] }],
  });
  return row!;
}

async function nextPosition(ctx: CommandContext, table: typeof o | typeof a, planId: Id): Promise<number> {
  const [found] = await ctx.tx.select({ last: max(table.position) }).from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.planId, planId)));
  return (found?.last ?? -1) + 1;
}

/** The plan the actor edits, locked: its state must let the actor's side change its content. */
async function editablePlan(ctx: CommandContext, planId: Id): Promise<PlanRow> {
  const { row, side } = await reachForWrite(ctx, planId);
  if (!mayEdit(row.state, row.draftedBy, side)) throw refuse('domain_rule_violated', row.state === 'draft' ? 'draft_of_manager' : 'plan_not_editable');
  return row;
}

/**
 * Adds an objective, or changes one: its text, its target level, or its state (`open`, `met`,
 * `dropped`; a reference objective is met when its kind says so, so it is only dropped or reopened).
 */
export const saveObjective = defineCommand('performance.saveObjective', async (ctx, input: SaveObjectiveInput): Promise<ItemChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const plan = await editablePlan(ctx, input.planId);
  if (!input.objectiveId) {
    const row = await insertObjective(ctx, plan, { ...input, kind: input.kind as ObjectiveKind }, await nextPosition(ctx, o, plan.id));
    return { id: row.id, version: row.version };
  }
  const [row] = await ctx.tx.select().from(o).where(and(eq(o.organizationId, ctx.organization.id), eq(o.id, input.objectiveId), eq(o.planId, plan.id))).for('update');
  if (!row) throw notFound('performance_development_objective');
  ctx.expectVersion(row.version);
  const state = input.state === undefined || input.state === null ? row.state : oneOf(OBJECTIVE_STATES, input.state, 'state');
  if (row.kind === 'reference' && state === 'met') throw refuse('domain_rule_violated', 'state_derived', ['state']);
  const text = input.text === undefined ? row.text : textOf(input.text, 'text', TEXT_LIMIT, { required: row.kind === 'text' });
  let targetLevel = row.targetLevel;
  if (row.kind === 'competency' && input.targetLevel !== undefined && input.targetLevel !== null) {
    targetLevel = (await objectiveFields(ctx, plan, { kind: 'competency', competencyId: row.competencyId, targetLevel: input.targetLevel })).targetLevel;
  }
  const [updated] = await ctx.tx.update(o)
    .set({ state, text, targetLevel, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(o.organizationId, ctx.organization.id), eq(o.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.development_objective.changed',
    subject: planSubject(plan),
    changes: [{ table: o, id: row.id, fields: [{ column: o.state, from: row.state, to: state }, o.text, o.targetLevel] }],
  });
  return { id: updated!.id, version: updated!.version };
});

export interface SaveActionInput {
  readonly planId: Id;
  readonly actionId?: Id | null;
  /** A shipped kind (`practice`, `course`...) or a contributed key (`learning.course`); fixed once added. */
  readonly kind?: string | null;
  readonly title?: string | null;
  readonly objectiveId?: Id | null;
  readonly tag?: ActionTag | null;
  readonly ownerKind?: OwnerKind | null;
  /** The named mentor, for `ownerKind: 'mentor'`. */
  readonly ownerPersonId?: Id | null;
  readonly dueOn?: LocalDate | null;
  /** A contributed kind's reference, chosen with its picker; fixed once added. */
  readonly ref?: string | null;
  readonly link?: string | null;
  readonly note?: string | null;
}

async function objectiveOf(ctx: CommandContext, planId: Id, objectiveId: Id | null | undefined): Promise<Id | null> {
  if (!objectiveId) return null;
  const [row] = await ctx.tx.select({ id: o.id }).from(o).where(and(eq(o.organizationId, ctx.organization.id), eq(o.id, objectiveId), eq(o.planId, planId)));
  if (!row) throw refuse('invalid_input', 'unknown_objective', ['objectiveId']);
  return row.id;
}

/** The owner of an action: the Person, their manager (resolved at every read), or a named mentor in force. */
async function ownerOf(ctx: CommandContext, plan: PlanRow, kind: unknown, personId: Id | null | undefined): Promise<{ ownerKind: OwnerKind; ownerPersonId: Id | null }> {
  const ownerKind = kind === undefined || kind === null ? 'person' : oneOf(OWNER_KINDS, kind, 'ownerKind');
  if (ownerKind !== 'mentor') return { ownerKind, ownerPersonId: null };
  if (!personId) throw refuse('invalid_input', 'mentor_required', ['ownerPersonId']);
  if (personId === plan.personId) throw refuse('invalid_input', 'mentor_is_person', ['ownerPersonId']);
  if ((await relationshipsInForce(ctx, personId)).length === 0) throw refuse('invalid_input', 'mentor_not_in_force', ['ownerPersonId']);
  return { ownerKind, ownerPersonId: personId };
}

/**
 * Adds an action, or changes one (title, objective, tag, owner, due date, link, note). A
 * contributed kind needs a reference chosen with its picker; its owner's `added` runs here.
 */
export const saveAction = defineCommand('performance.saveAction', async (ctx, input: SaveActionInput): Promise<ItemChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const plan = await editablePlan(ctx, input.planId);
  const tag = input.tag === undefined || input.tag === null ? null : oneOf(ACTION_TAGS, input.tag, 'tag');
  const link = linkOf(input.link);
  const note = textOf(input.note, 'note', TEXT_LIMIT);
  const objectiveId = await objectiveOf(ctx, plan.id, input.objectiveId);
  const owner = await ownerOf(ctx, plan, input.ownerKind, input.ownerPersonId);
  const title = textOf(input.title, 'title', TITLE_LIMIT, { required: true })!;
  if (!input.actionId) {
    const kind = typeof input.kind === 'string' ? input.kind : '';
    const contributed = isShippedKind(kind) ? null : developmentActionKind(kind);
    if (!isShippedKind(kind) && !contributed) throw refuse('invalid_input', 'unknown_kind', ['kind']);
    const ref = contributed ? textOf(input.ref, 'ref', TITLE_LIMIT, { required: true }) : null;
    if (!contributed && input.ref) throw refuse('invalid_input', 'ref_not_expected', ['ref']);
    const id = newId();
    const [row] = await ctx.tx.insert(a).values({
      id,
      organizationId: ctx.organization.id,
      planId: plan.id,
      personId: plan.personId,
      objectiveId,
      kind,
      title,
      tag,
      ...owner,
      dueOn: input.dueOn ?? null,
      externalRef: ref,
      link,
      note,
      position: await nextPosition(ctx, a, plan.id),
      updatedAt: ctx.clock.now(),
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'performance.development_action.added',
      subject: planSubject(plan),
      changes: [{ table: a, id, fields: [a.kind, a.title, a.ownerKind, a.ownerPersonId, a.dueOn, a.externalRef] }],
    });
    if (contributed?.added && ref) await contributed.added(ctx, { personId: plan.personId, ref, actionId: id, relationshipId: plan.relationshipId, dueOn: input.dueOn ?? null });
    return { id, version: row!.version };
  }
  const [row] = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, input.actionId), eq(a.planId, plan.id))).for('update');
  if (!row) throw notFound('performance_development_action');
  ctx.expectVersion(row.version);
  if (input.kind && input.kind !== row.kind) throw refuse('invalid_input', 'kind_fixed', ['kind']);
  if (input.ref && input.ref !== row.externalRef) throw refuse('invalid_input', 'ref_fixed', ['ref']);
  const [updated] = await ctx.tx.update(a)
    .set({ title, objectiveId, tag, ...owner, dueOn: input.dueOn ?? null, link, note, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.development_action.changed',
    subject: planSubject(plan),
    changes: [{ table: a, id: row.id, fields: [a.title, a.objectiveId, a.tag, a.ownerKind, a.ownerPersonId, a.dueOn, a.link, a.note] }],
  });
  return { id: updated!.id, version: updated!.version };
});

export interface ProgressInput {
  readonly actionId: Id;
  readonly state?: ActionState | null;
  readonly note?: string | null;
  readonly link?: string | null;
}

/** Who records progress on an action: the Person or their manager today, or the action's named mentor. */
async function progressReach(ctx: CommandContext, action: ActionRow): Promise<PlanRow> {
  try {
    const reached = await reachPlan(ctx, action.planId);
    if (reached.role !== 'hr') {
      await authorizeSide(ctx, reached.row, reached.role);
      return reached.row;
    }
  }
  catch (error) {
    if (!HuvelaError.is(error) || error.code !== 'not_found') throw error;
  }
  const [mentoring] = await mentorActions(ctx, eq(a.id, action.id));
  if (mentoring && mentoring.action.ownerPersonId === await linkedPersonOf(ctx)) return mentoring.plan;
  throw notFound('performance_development_action');
}

/**
 * Records progress on an action of an active plan: its state (`not_started`, `in_progress`,
 * `done`, `cancelled`), a note and a link as evidence. A contributed kind's status is derived, so
 * only cancelling it is recorded here (its owner's `withdrawn` runs).
 */
export const recordActionProgress = defineCommand('performance.recordActionProgress', async (ctx, input: ProgressInput): Promise<ItemChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const [found] = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, input.actionId)));
  if (!found) throw notFound('performance_development_action');
  const plan = await progressReach(ctx, found);
  if (plan.state !== 'active') throw refuse('domain_rule_violated', 'plan_not_active');
  const [row] = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, found.id))).for('update');
  if (!row) throw notFound('performance_development_action');
  ctx.expectVersion(row.version);
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'action_cancelled');
  const state = input.state === undefined || input.state === null ? row.state : oneOf(ACTION_STATES, input.state, 'state');
  const contributed = isShippedKind(row.kind) ? null : developmentActionKind(row.kind);
  if (!isShippedKind(row.kind) && state !== row.state && state !== 'cancelled') throw refuse('domain_rule_violated', 'status_derived', ['state']);
  const note = input.note === undefined ? row.note : textOf(input.note, 'note', TEXT_LIMIT);
  const link = input.link === undefined ? row.link : linkOf(input.link);
  const completedOn = state === 'done' ? (row.completedOn ?? developmentToday(ctx)) : null;
  const [updated] = await ctx.tx.update(a)
    .set({ state, note, link, completedOn, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.development_action.progressed',
    subject: { kind: actionKind, id: row.id, personId: plan.personId, legalEntityId: plan.legalEntityId, employmentRelationshipId: plan.relationshipId },
    changes: [{ table: a, id: row.id, fields: [{ column: a.state, from: row.state, to: state }, a.note, a.link] }],
  });
  if (state === 'cancelled' && contributed?.withdrawn && row.externalRef) await contributed.withdrawn(ctx, { personId: plan.personId, ref: row.externalRef, actionId: row.id });
  return { id: updated!.id, version: updated!.version };
});
