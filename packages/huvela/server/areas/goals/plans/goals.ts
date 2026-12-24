/**
 * Goals and Key Results in Goal Plans (ADR 0110, ADR 0111, ADR 0114), including the distinction
 * between a free edit and a Goal Revision.
 *
 * - `draftGoal(ctx, { cycleId, owner, definition, visibility?, accountableRelationshipId?, preset? })`:
 *   a draft in the owner's plan (made on first use), by the owner, the current manager, the Unit
 *   Head, or a Goals Steward. Send an idempotency key.
 * - `editGoal` edits a definition directly, records a Goal Revision, or submits it for approval.
 * - `activateGoal(ctx, { goalId })`: a draft becomes active where the cycle asks for no approval
 *   ("activation (no approval)"); with approval on, it refuses, and the plan is submitted with
 *   `submitPlan`.
 * - `cancelGoal(ctx, { goalId, reason })`: dropped with a reason and a date; it keeps its history.
 * - `reassignGoal(ctx, { goalId, owner?, accountableRelationshipId?, reason })`: another owner (with
 *   authority over both) or another Accountable of a collective goal.
 * - `manageAudience(ctx, { goalId, visibility?, contributors?, reporters?, namedViewers? })`:
 *   visibility (the owner of a person goal widens it; anyone who edits it narrows it), Contributors
 *   (relationships or units, dated) and the Reporter of each Key Result. `confidential` asks for
 *   `huvela.goals.confidential`, and only a confidential goal takes named viewers.
 *
 * Hidden: who may do what (`./authority.ts`), the cycle's scope and phase, the `performance` trait
 * (no individual goal for a contractor or an external worker), the Accountable suggested from the
 * Unit Head, the defaults of the definition, stable Key Result and milestone ids, plans made on
 * first use, and the audit events.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { type AuditChange, type AuditSubject, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type CycleRow, cycleToday, phaseToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_USE, goalKind, goalPlanKind, noPermission, notFound, refuse, refuseFields } from '../cycles/kinds';
import { type GoalOwner, checkOwnerInScope, hasPerformanceTrait } from '../cycles/scope';
import { scheduleReminder } from '../updates/reminders';
import { requestGoalAcknowledgement } from './assignment';
import { type Authority, type OwnerFacts, authorityOver, holdsConfidential } from './authority';
import { baselineOf, definitions, ensureDefinition, scheduleBaseline, snapshotOf } from './definitions';
import { lockSourceGraph, validateAudienceChange, validateSources } from './sources';
import { type Definition, type DefinitionInput, type KeyResultLine, checkDefinition } from './domain/definition';
import type { Preset, SetBy, Visibility } from './domain/model';
import { mayChangeVisibility } from './domain/visibility';
import { goalDetailOf } from './reads';
import { checkPlanWeights, lockPlan, planRows, requestRevision } from './plan-lifecycle';
import { goalsContributor, goalsGoal, goalsKeyResult, goalsNamedViewer, goalsPlan } from './schema';
import { visibleGoals } from './visibility';

export type GoalRow = typeof goalsGoal.$inferSelect;
type PlanRow = typeof goalsPlan.$inferSelect;

export interface DraftGoalInput {
  readonly cycleId: Id;
  readonly owner: GoalOwner;
  readonly definition: DefinitionInput;
  readonly visibility?: Visibility | null;
  /** A collective goal's Accountable; a unit goal's defaults to the Unit Head. */
  readonly accountableRelationshipId?: Id | null;
  readonly preset?: Preset | null;
}

export interface EditGoalInput {
  readonly goalId: Id;
  readonly definition: DefinitionInput;
  readonly reason?: string;
  readonly kind?: 'change' | 'correction';
  readonly effectiveOn?: LocalDate;
}

export interface CancelGoalInput {
  readonly goalId: Id;
  readonly reason: string;
}

export interface ReassignGoalInput {
  readonly goalId: Id;
  readonly owner?: GoalOwner | null;
  readonly accountableRelationshipId?: Id | null;
  readonly reason: string;
}

export interface ManageAudienceInput {
  readonly goalId: Id;
  readonly visibility?: Visibility | null;
  /** The whole list: those left out stop being Contributors today. */
  readonly contributors?: readonly ({ readonly relationshipId: Id } | { readonly unitId: Id })[] | null;
  /** A Key Result's Reporter, or `null` to have none. */
  readonly reporters?: readonly { readonly keyResultId: Id; readonly relationshipId: Id | null }[] | null;
  readonly namedViewers?: readonly Id[] | null;
}

const REASON_MAX = 1000;

/** The goals of a viewer who may use goals at all. */
export function requireGoalsUser(ctx: OperationContext): void {
  if (!ctx.can(GOALS_USE) && !ctx.can(GOALS_MANAGE)) throw noPermission(GOALS_USE);
}

const ownerKeyOf = (owner: OwnerFacts): string => (owner.kind === 'organization' ? 'organization' : owner.kind === 'org_unit' ? `org_unit:${owner.unitId}` : `relationship:${owner.relationshipId}`);

/** The facts of an owner as given, with the Person and Legal Entity of a relationship. */
export async function ownerFactsOf(ctx: OperationContext, owner: GoalOwner): Promise<OwnerFacts> {
  if (owner.kind === 'organization') return { kind: 'organization', unitId: null, relationshipId: null, personId: null, legalEntityId: null };
  if (owner.kind === 'org_unit') return { kind: 'org_unit', unitId: owner.unitId, relationshipId: null, personId: null, legalEntityId: null };
  const facts = await people(ctx).employment(ctx, { relationshipId: owner.relationshipId });
  if (!facts) throw refuse('invalid_input', 'relationship_not_in_force', ['owner', 'relationshipId']);
  return { kind: 'relationship', unitId: null, relationshipId: facts.relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId };
}

/** The facts of a goal's owner, with its Accountable. */
export const ownerFactsOfGoal = (row: GoalRow): OwnerFacts => ({
  kind: row.ownerKind,
  unitId: row.ownerUnitId,
  relationshipId: row.ownerRelationshipId,
  personId: row.ownerPersonId,
  legalEntityId: row.ownerLegalEntityId,
  accountablePersonId: row.accountablePersonId,
});

/** The date a cycle's rules are read on: today, kept inside the cycle. */
const dateIn = (ctx: OperationContext, cycle: CycleRow): LocalDate => LocalDate.min(LocalDate.max(cycleToday(ctx, cycle), cycle.startsOn), cycle.endsOn);

/** One goal of the Organization, or `null`; `lock` takes the row for a change. */
export async function findGoal(ctx: OperationContext, id: Id, options: { readonly lock?: boolean } = {}): Promise<GoalRow | null> {
  const query = ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

async function planFor(ctx: CommandContext, cycle: CycleRow, owner: OwnerFacts): Promise<PlanRow> {
  const ownerKey = ownerKeyOf(owner);
  const [existing] = await ctx.tx.select().from(goalsPlan)
    .where(and(eq(goalsPlan.organizationId, ctx.organization.id), eq(goalsPlan.cycleId, cycle.id), eq(goalsPlan.ownerKey, ownerKey)));
  if (existing) return existing;
  const [created] = await ctx.tx.insert(goalsPlan).values({
    organizationId: ctx.organization.id,
    cycleId: cycle.id,
    ownerKind: owner.kind,
    ownerUnitId: owner.unitId,
    ownerRelationshipId: owner.relationshipId,
    ownerPersonId: owner.personId,
    ownerLegalEntityId: owner.legalEntityId,
    ownerKey,
  }).returning() as [PlanRow];
  await recordAuditEvent(ctx, {
    action: 'goals.plan.created',
    subject: anchored(goalPlanKind, created.id, owner),
    changes: [{ table: goalsPlan, id: created.id, fields: [goalsPlan.cycleId, goalsPlan.ownerKind] }],
  });
  return created;
}

/** The relationship that answers for a collective goal, with its Person; it must be in force. */
async function accountableOf(ctx: OperationContext, owner: OwnerFacts, given: Id | null | undefined, on: LocalDate): Promise<{ relationshipId: Id; personId: Id } | null> {
  if (owner.kind === 'relationship') {
    if (given) throw refuse('invalid_input', 'accountable_for_person_goal', ['accountableRelationshipId']);
    return null;
  }
  const relationshipId = given ?? (owner.kind === 'org_unit' && owner.unitId ? await people(ctx).unitHead(ctx, { unitId: owner.unitId, on }) : null);
  if (!relationshipId) throw refuse('invalid_input', 'accountable_required', ['accountableRelationshipId']);
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [relationshipId] });
  if (!facts) throw refuse('invalid_input', 'accountable_not_in_force', ['accountableRelationshipId']);
  return { relationshipId, personId: facts.personId };
}

/** The owner's checks for a cycle: in scope, and the `performance` trait for a relationship. */
async function checkOwner(ctx: OperationContext, cycle: CycleRow, owner: GoalOwner, facts: OwnerFacts, on: LocalDate): Promise<void> {
  await checkOwnerInScope(ctx, cycle, owner, on);
  if (facts.kind === 'relationship' && !(await hasPerformanceTrait(ctx, facts.relationshipId!, on))) {
    throw refuse('domain_rule_violated', 'no_performance_trait', ['owner', 'relationshipId']);
  }
}

/** The actor's authority, or the typed refusal. */
async function requireAuthority(ctx: OperationContext, owner: OwnerFacts, on: LocalDate): Promise<Authority> {
  const authority = await authorityOver(ctx, owner, on);
  if (!authority) throw refuse('no_access', 'not_your_goal');
  return authority;
}

const setByOf = (authority: Authority): SetBy => (authority === 'manager' ? 'manager' : authority === 'steward' ? 'steward' : 'owner');

export function checkedDefinition(input: DefinitionInput, cycle: Pick<CycleRow, 'startsOn' | 'endsOn'>, allowMissingValues = false) {
  const checked = checkDefinition(input, cycle, () => newId(), allowMissingValues);
  if (!checked.definition) throw refuseFields(checked.problems.map(item => ({ path: ['definition', ...item.path], rule: item.rule })));
  return checked.definition;
}

export function lineValues(line: KeyResultLine, position: number) {
  return {
    position,
    title: line.title,
    kind: line.kind,
    direction: line.direction,
    unitLabel: line.unitLabel,
    currency: line.currency,
    startValue: line.startValue,
    targetValue: line.targetValue,
    bound: line.bound,
    lowerValue: line.lowerValue,
    upperValue: line.upperValue,
    observationCadence: line.observationCadence,
    milestones: line.milestones,
    weight: line.weight,
    source: line.source ?? 'update' as const,
    indicatorId: line.indicatorId as Id | null | undefined ?? null,
    bindingMode: line.bindingMode ?? null,
    sourceGoalId: line.sourceGoalId as Id | null | undefined ?? null,
    pace: line.pace,
  };
}

/** The relationship the actor acts as when setting a goal, for `set_by_relationship_id`. */
async function actingRelationship(ctx: OperationContext): Promise<Id | null> {
  return (await accessContext(ctx)).relationshipIds[0] ?? null;
}

/** Who the actor is, decided by the demo; every command asks the access module. */
interface WriteOptions {
  readonly as?: Authority;
  /** The relationship the demo's actor sets a goal as. */
  readonly asRelationshipId?: Id | null;
}

/** Drafts a goal with every rule but who the actor is, `as` deciding it for the demo; the command comes here. */
export async function writeDraft(ctx: CommandContext, input: DraftGoalInput & {
  readonly newId?: Id;
  readonly code?: string;
  readonly importRunId?: Id;
  readonly batchId?: Id;
  readonly predecessorGoalId?: Id;
}, options: WriteOptions & { readonly on?: LocalDate; readonly template?: boolean; readonly journey?: boolean } = {}): Promise<GoalRow> {
  await lockSourceGraph(ctx);
  const cycle = await requireCycle(ctx, input.cycleId);
  if (cycle.state === 'closed') throw refuse('domain_rule_violated', 'cycle_closed', ['cycleId']);
  const on = options.on ?? dateIn(ctx, cycle);
  const owner = await ownerFactsOf(ctx, input.owner);
  await checkOwner(ctx, cycle, input.owner, owner, on);
  const authority = options.as ?? await requireAuthority(ctx, owner, on);
  if (!options.journey && phaseToday(ctx, cycle) !== 'planning' && cycle.settings.lateGoals === 'steward_only' && authority !== 'steward') {
    throw refuse('domain_rule_violated', 'late_goals_steward_only', ['cycleId']);
  }
  const definition = checkedDefinition(input.definition, cycle, options.template);
  const accountable = await accountableOf(ctx, owner, input.accountableRelationshipId, on);
  const fallback: Visibility = owner.kind === 'relationship' ? cycle.settings.personGoalVisibility : 'organization';
  const visibility = input.visibility ?? fallback;
  const confidential = visibility === 'confidential' && await holdsConfidential(ctx, owner);
  if (!mayChangeVisibility({ ownerKind: owner.kind, from: fallback, to: visibility, as: authority, holdsConfidential: confidential })) {
    throw refuse('no_access', 'widen_owner_only', ['visibility']);
  }
  const plan = await planFor(ctx, cycle, owner);
  await requireUnsubmittedPlan(ctx, plan.id);
  const [row] = await ctx.tx.insert(goalsGoal).values({
    ...(input.newId ? { id: input.newId } : {}),
    code: input.code,
    importRunId: input.importRunId,
    batchId: input.batchId,
    predecessorGoalId: input.predecessorGoalId,
    organizationId: ctx.organization.id,
    planId: plan.id,
    cycleId: cycle.id,
    ownerKind: owner.kind,
    ownerUnitId: owner.unitId,
    ownerRelationshipId: owner.relationshipId,
    ownerPersonId: owner.personId,
    ownerLegalEntityId: owner.legalEntityId,
    accountableRelationshipId: accountable?.relationshipId ?? null,
    accountablePersonId: accountable?.personId ?? null,
    visibility,
    preset: input.preset ?? (definition.keyResults.length > 0 ? 'okr' : 'simple'),
    setBy: setByOf(authority),
    setByRelationshipId: options.asRelationshipId === undefined ? await actingRelationship(ctx) : options.asRelationshipId,
    title: definition.title,
    description: definition.description,
    ambition: definition.ambition,
    startsOn: definition.startsOn,
    dueOn: definition.dueOn,
    weight: definition.weight,
  }).returning() as [GoalRow];
  await validateSources(ctx, row, definition, on);
  const lines = definition.keyResults.length === 0
    ? []
    : await ctx.tx.insert(goalsKeyResult).values(definition.keyResults.map((line, position) => ({
        organizationId: ctx.organization.id,
        goalId: row.id,
        ...lineValues(line, position),
      }))).returning({ id: goalsKeyResult.id });
  await recordAuditEvent(ctx, {
    action: 'goals.goal.drafted',
    subject: subjectOf(row),
    changes: [
      { table: goalsGoal, id: row.id, fields: [goalsGoal.title, goalsGoal.description, goalsGoal.ambition, goalsGoal.startsOn, goalsGoal.dueOn, goalsGoal.visibility, goalsGoal.setBy, goalsGoal.code, goalsGoal.batchId, goalsGoal.predecessorGoalId] },
      ...lines.map(line => ({ table: goalsKeyResult, id: line.id, fields: [goalsKeyResult.title, goalsKeyResult.kind, goalsKeyResult.startValue, goalsKeyResult.targetValue] })),
    ],
  });
  return row;
}

/** The audit subject of a goal: the goal, and the Person and relationship of a person goal. */
export function subjectOf(row: Pick<GoalRow, 'id' | 'ownerPersonId' | 'ownerRelationshipId' | 'ownerLegalEntityId'>): AuditSubject {
  return anchored(goalKind, row.id, { personId: row.ownerPersonId, relationshipId: row.ownerRelationshipId, legalEntityId: row.ownerLegalEntityId });
}

/** An audit subject with the anchors of a person goal, when it has them. */
function anchored(kind: AuditSubject['kind'], id: Id, owner: { personId: Id | null; relationshipId: Id | null; legalEntityId: Id | null }): AuditSubject {
  return {
    kind,
    id,
    ...(owner.personId ? { personId: owner.personId } : {}),
    ...(owner.relationshipId ? { employmentRelationshipId: owner.relationshipId } : {}),
    ...(owner.legalEntityId ? { legalEntityId: owner.legalEntityId } : {}),
  };
}

/** A goal for a change: it exists, the version matches, and the actor has authority over it. */
async function forChange(ctx: CommandContext, goalId: Id, as?: Authority, definitionWrite = false): Promise<{ row: GoalRow; cycle: CycleRow; authority: Authority; on: LocalDate }> {
  if (definitionWrite) {
    const goal = await findGoal(ctx, goalId);
    if (!goal) throw notFound('goal');
    await lockPlan(ctx, goal.planId);
  }
  const row = await findGoal(ctx, goalId, { lock: true });
  if (!row) throw notFound('goal');
  const cycle = await requireCycle(ctx, row.cycleId);
  const on = dateIn(ctx, cycle);
  const authority = as ?? await authorityOver(ctx, ownerFactsOfGoal(row), on);
  // A goal the actor has no authority over is not revealed by a write either.
  if (!authority || (!as && row.visibility === 'confidential')) {
    if ((await visibleGoals(ctx, { kind: 'goal', goalId })).length === 0) throw notFound('goal');
    if (!authority) throw refuse('no_access', 'not_your_goal');
  }
  ctx.expectVersion(row.version);
  if (cycle.state === 'closed') throw refuse('domain_rule_violated', 'cycle_closed');
  return { row, cycle, authority, on };
}

async function bump(ctx: CommandContext, row: GoalRow, values: Partial<typeof goalsGoal.$inferInsert>): Promise<GoalRow> {
  const [updated] = await ctx.tx.update(goalsGoal).set({ ...values, version: row.version + 1 }).where(eq(goalsGoal.id, row.id)).returning() as [GoalRow];
  return updated;
}

async function requireUnsubmittedPlan(ctx: CommandContext, planId: Id) {
  if ((await lockPlan(ctx, planId)).state === 'submitted') throw refuse('domain_rule_violated', 'plan_under_review');
}

/** Whether a change of the definition is still a free edit: a draft or proposed goal, or any goal before the plan lock. */
export const freeEdit = (row: Pick<GoalRow, 'state'>, cycle: CycleRow, today: LocalDate): boolean =>
  row.state === 'draft' || row.state === 'proposed' || (row.state === 'active' && LocalDate.isBefore(today, cycle.planLockOn));

export async function writeEdit(ctx: CommandContext, input: EditGoalInput, options: WriteOptions & { readonly origin?: { importRunId: Id } } = {}) {
  await lockSourceGraph(ctx);
  const { row, cycle, authority } = await forChange(ctx, input.goalId, options.as, true);
  if (row.state === 'closed' || row.state === 'cancelled') throw refuse('domain_rule_violated', 'goal_not_editable');
  const plan = await lockPlan(ctx, row.planId);
  const today = cycleToday(ctx, cycle);
  const free = freeEdit(row, cycle, today);
  const definition = checkedDefinition(input.definition, cycle);
  await validateSources(ctx, row, definition, today);
  const current = await snapshotOf(ctx, row);
  const ids = definition.keyResults.flatMap(line => line.id ? [line.id] : []);
  if (new Set(ids).size !== ids.length || ids.some(id => !current.keyResults.some(line => line.id === id))) {
    throw refuse('invalid_input', 'unknown_key_result', ['definition', 'keyResults']);
  }
  const structural = JSON.stringify({ ...current, title: null, description: null }) !== JSON.stringify({ ...definition, title: null, description: null });
  const managerDecision = row.state === 'active' && row.setBy === 'manager' && authority === 'owner' && structural;
  const pending = managerDecision || (row.state === 'active' && !free && structural && cycle.settings.approval === 'on_activation_and_change');
  if (plan.state === 'submitted' && !pending) throw refuse('domain_rule_violated', 'plan_under_review');
  if (free && !pending) {
    if (row.state === 'active') checkPlanWeights(cycle, await planRows(ctx, plan.id), { id: row.id, weight: definition.weight });
    if (row.state === 'active') await ensureDefinition(ctx, row, today);
    const updated = await applyDefinition(ctx, row, definition, today);
    if (row.state === 'active') await definitions.change(ctx, { subjectId: row.id, from: today, value: { definition: await snapshotOf(ctx, updated) }, origin: options.origin });
    return { outcome: 'edited' as const, row: updated };
  }
  const reason = input.reason?.trim();
  if (!reason || reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_required', ['reason']);
  const kind = input.kind ?? 'change';
  const effectiveOn = input.effectiveOn ?? today;
  if (LocalDate.isBefore(today, effectiveOn) || (kind === 'change' && effectiveOn !== today)
    || (row.activatedOn && LocalDate.isBefore(effectiveOn, row.activatedOn))) {
    throw refuse('invalid_input', 'revision_date', ['effectiveOn']);
  }
  checkPlanWeights(cycle, await planRows(ctx, plan.id), { id: row.id, weight: definition.weight });
  if (pending) {
    await requestRevision(ctx, plan, row, definition, { kind, reason, effectiveOn });
    return { outcome: 'revision_pending' as const, row: await bump(ctx, row, {}) };
  }
  return { outcome: 'revised' as const, row: await applyRevision(ctx, row, cycle, definition, { kind, reason, effectiveOn }) };
}

export interface Revision {
  readonly kind: 'change' | 'correction';
  readonly reason: string;
  readonly effectiveOn: LocalDate;
}

export async function applyRevision(ctx: CommandContext, row: GoalRow, cycle: CycleRow, definition: Definition, revision: Revision) {
  const today = cycleToday(ctx, cycle);
  await ensureDefinition(ctx, row, today);
  const baseline = await baselineOf(ctx, row, cycle);
  const input = { subjectId: row.id, from: revision.effectiveOn, reason: revision.reason, value: { definition: {
    ...definition,
    keyResults: definition.keyResults.map(line => ({ ...line, id: line.id ?? newId() })),
  } } };
  if (revision.kind === 'change') await definitions.change(ctx, input);
  else await definitions.correct(ctx, input);
  const current = await definitions.at(ctx, { subjectId: row.id, date: today });
  if (current.state !== 'known') throw new Error('A revised goal must have a current definition');
  return applyDefinition(ctx, row, current.value.definition, today, { baselineId: baseline?.id ?? null, capturedOn: baseline?.capturedOn ?? null, reason: revision.reason });
}

async function applyDefinition(ctx: CommandContext, row: GoalRow, definition: Definition, today: LocalDate, revision?: { baselineId: Id | null; capturedOn: LocalDate | null; reason: string }): Promise<GoalRow> {
  await validateSources(ctx, row, definition, today);
  const existing = await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, row.id)));
  const known = new Set(existing.map(item => item.id));
  const kept = new Set(definition.keyResults.flatMap(line => (line.id ? [line.id] : [])));
  const removed = existing.filter(item => !kept.has(item.id) && item.state === 'active');
  const changes: AuditChange[] = [];
  for (const [position, line] of definition.keyResults.entries()) {
    if (line.id && known.has(line.id as Id)) {
      await ctx.tx.update(goalsKeyResult).set({ ...lineValues(line, position), state: 'active', droppedOn: null, dropReason: null, version: sql`${goalsKeyResult.version} + 1` }).where(eq(goalsKeyResult.id, line.id as Id));
      changes.push({ table: goalsKeyResult, id: line.id as Id, fields: [goalsKeyResult.title, goalsKeyResult.startValue, goalsKeyResult.targetValue, goalsKeyResult.weight] });
    }
    else {
      const [added] = await ctx.tx.insert(goalsKeyResult).values({ ...(line.id ? { id: line.id as Id } : {}), organizationId: ctx.organization.id, goalId: row.id, ...lineValues(line, position) }).returning({ id: goalsKeyResult.id });
      changes.push({ table: goalsKeyResult, id: added!.id, fields: [goalsKeyResult.title, goalsKeyResult.kind] });
    }
  }
  if (removed.length > 0) {
    // A draft's line goes; an active goal's line is dropped and kept, so its Readings keep their line.
    if (row.state === 'active') {
      await ctx.tx.update(goalsKeyResult).set({ state: 'dropped', droppedOn: today, dropReason: revision?.reason ?? null }).where(inArray(goalsKeyResult.id, removed.map(item => item.id)));
    }
    else {
      await ctx.tx.delete(goalsKeyResult).where(inArray(goalsKeyResult.id, removed.map(item => item.id)));
    }
    for (const item of removed) changes.push({ table: goalsKeyResult, id: item.id, fields: [{ column: goalsKeyResult.state, from: item.state, to: row.state === 'active' ? 'dropped' : 'removed' }] });
  }
  const updated = await bump(ctx, row, {
    title: definition.title,
    description: definition.description,
    ambition: definition.ambition,
    startsOn: definition.startsOn,
    dueOn: definition.dueOn,
    weight: definition.weight,
    ...(revision ? { baselineDefinitionId: revision.baselineId, baselineCapturedOn: revision.capturedOn } : {}),
  });
  await recordAuditEvent(ctx, {
    action: revision ? 'goals.goal.revised' : 'goals.goal.edited',
    subject: subjectOf(updated),
    ...(revision ? { reason: revision.reason } : {}),
    changes: [
      {
        table: goalsGoal,
        id: row.id,
        fields: [
          { column: goalsGoal.title, from: row.title, to: updated.title },
          { column: goalsGoal.description, from: row.description, to: updated.description },
          { column: goalsGoal.ambition, from: row.ambition, to: updated.ambition },
          { column: goalsGoal.startsOn, from: row.startsOn, to: updated.startsOn },
          { column: goalsGoal.dueOn, from: row.dueOn, to: updated.dueOn },
        ],
      },
      ...changes,
    ],
  });
  return updated;
}

export async function writeActivation(ctx: CommandContext, input: { readonly goalId: Id }, options: WriteOptions = {}): Promise<GoalRow> {
  const { row, cycle } = await forChange(ctx, input.goalId, options.as, true);
  await requireUnsubmittedPlan(ctx, row.planId);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'goal_not_draft');
  if (cycle.settings.approval !== 'none') throw refuse('domain_rule_violated', 'approval_required');
  if (cycle.settings.goalWeights) throw refuse('domain_rule_violated', 'submit_whole_plan');
  return activateDefinition(ctx, row, cycle);
}

export async function activateDefinition(ctx: CommandContext, row: GoalRow, cycle: CycleRow): Promise<GoalRow> {
  const today = cycleToday(ctx, cycle);
  const definition = await snapshotOf(ctx, row);
  checkedDefinition(definition, cycle);
  const addedAfterLock = !LocalDate.isBefore(today, cycle.planLockOn);
  const snapshot = await definitions.change(ctx, { subjectId: row.id, from: today, value: { definition }, ...(row.importRunId ? { origin: { importRunId: row.importRunId } } : {}) });
  const updated = await bump(ctx, row, { state: 'active', activatedOn: today, addedAfterLock, baselineDefinitionId: addedAfterLock ? snapshot.id : null, baselineCapturedOn: addedAfterLock ? today : null });
  await recordAuditEvent(ctx, {
    action: 'goals.goal.activated',
    subject: subjectOf(updated),
    changes: [{ table: goalsGoal, id: row.id, fields: [{ column: goalsGoal.state, from: row.state, to: 'active' }, { column: goalsGoal.activatedOn, to: today }] }],
  });
  // The first update reminder of whoever answers for the goal (the updates group).
  const answers = updated.ownerPersonId ?? updated.accountablePersonId;
  if (answers) await scheduleReminder(ctx, answers);
  if (!addedAfterLock) await scheduleBaseline(ctx, updated, cycle);
  await requestGoalAcknowledgement(ctx, updated, cycle);
  return updated;
}

export async function writeCancellation(ctx: CommandContext, input: CancelGoalInput): Promise<GoalRow> {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_required', ['reason']);
  const { row, cycle, authority } = await forChange(ctx, input.goalId, undefined, true);
  const plan = await lockPlan(ctx, row.planId);
  if (plan.state === 'submitted') throw refuse('domain_rule_violated', 'plan_under_review');
  if (row.state === 'closed' || row.state === 'cancelled') throw refuse('domain_rule_violated', 'goal_not_cancellable');
  const today = cycleToday(ctx, cycle);
  if (row.state === 'active' && cycle.settings.goalWeights) throw refuse('domain_rule_violated', 'submit_whole_plan');
  if (row.state === 'active' && ((row.setBy === 'manager' && authority === 'owner')
    || (!freeEdit(row, cycle, today) && cycle.settings.approval === 'on_activation_and_change'))) {
    await requestRevision(ctx, plan, row, await snapshotOf(ctx, row), { kind: 'change', reason, effectiveOn: today, cancel: true });
    return bump(ctx, row, {});
  }
  return applyCancellation(ctx, row, cycle, reason);
}

export async function applyCancellation(ctx: CommandContext, row: GoalRow, cycle: CycleRow, reason: string): Promise<GoalRow> {
  const today = cycleToday(ctx, cycle);
  if (row.state === 'active') await ensureDefinition(ctx, row, today);
  const baseline = await baselineOf(ctx, row, cycle);
  if (row.state === 'active' && !freeEdit(row, cycle, today)) {
    await definitions.change(ctx, { subjectId: row.id, from: today, reason, value: { definition: await snapshotOf(ctx, row) } });
  }
  const updated = await bump(ctx, row, { state: 'cancelled', cancelledOn: today, cancelReason: reason, baselineDefinitionId: baseline?.id ?? null, baselineCapturedOn: baseline?.capturedOn ?? null });
  await recordAuditEvent(ctx, {
    action: 'goals.goal.cancelled',
    subject: subjectOf(updated),
    reason,
    changes: [{ table: goalsGoal, id: row.id, fields: [{ column: goalsGoal.state, from: row.state, to: 'cancelled' }, { column: goalsGoal.cancelledOn, to: today }] }],
  });
  return updated;
}

export async function writeReassignment(ctx: CommandContext, input: ReassignGoalInput): Promise<GoalRow> {
  await lockSourceGraph(ctx);
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (!input.owner && input.accountableRelationshipId === undefined) throw refuse('invalid_input', 'nothing_to_reassign', ['owner']);
  const { row, cycle, on } = await forChange(ctx, input.goalId, undefined, !!input.owner);
  if (row.state === 'closed' || row.state === 'cancelled') throw refuse('domain_rule_violated', 'goal_not_editable');
  const values: Partial<typeof goalsGoal.$inferInsert> = {};
  let target = ownerFactsOfGoal(row);
  if (input.owner) {
    await requireUnsubmittedPlan(ctx, row.planId);
    if (!freeEdit(row, cycle, cycleToday(ctx, cycle))) throw refuse('domain_rule_violated', 'revision_needed');
    target = await ownerFactsOf(ctx, input.owner);
    await checkOwner(ctx, cycle, input.owner, target, on);
    await requireAuthority(ctx, target, on);
    const plan = await planFor(ctx, cycle, target);
    await requireUnsubmittedPlan(ctx, plan.id);
    const grouped = (kind: string) => (kind === 'relationship' ? 'person' : 'collective');
    Object.assign(values, {
      planId: plan.id,
      ownerKind: target.kind,
      ownerUnitId: target.unitId,
      ownerRelationshipId: target.relationshipId,
      ownerPersonId: target.personId,
      ownerLegalEntityId: target.legalEntityId,
      ...(grouped(target.kind) === grouped(row.ownerKind) ? {} : { visibility: target.kind === 'relationship' ? cycle.settings.personGoalVisibility : 'organization' }),
    });
  }
  if (target.kind === 'relationship') Object.assign(values, { accountableRelationshipId: null, accountablePersonId: null });
  else if (input.owner || input.accountableRelationshipId !== undefined) {
    const accountable = await accountableOf(ctx, target, input.accountableRelationshipId ?? row.accountableRelationshipId, on);
    Object.assign(values, { accountableRelationshipId: accountable?.relationshipId ?? null, accountablePersonId: accountable?.personId ?? null });
  }
  if (input.owner) await validateAudienceChange(ctx, { ...row, ...values }, on);
  const updated = await bump(ctx, row, values);
  await recordAuditEvent(ctx, {
    action: 'goals.goal.reassigned',
    subject: subjectOf(updated),
    reason,
    changes: [{
      table: goalsGoal,
      id: row.id,
      fields: [
        { column: goalsGoal.ownerKind, from: row.ownerKind, to: updated.ownerKind },
        { column: goalsGoal.ownerUnitId, from: row.ownerUnitId, to: updated.ownerUnitId },
        { column: goalsGoal.ownerRelationshipId, from: row.ownerRelationshipId, to: updated.ownerRelationshipId },
        { column: goalsGoal.accountableRelationshipId, from: row.accountableRelationshipId, to: updated.accountableRelationshipId },
      ],
    }],
  });
  return updated;
}

export async function writeAudience(ctx: CommandContext, input: ManageAudienceInput, options: WriteOptions = {}): Promise<GoalRow> {
  await lockSourceGraph(ctx);
  const { row, cycle, authority, on } = await forChange(ctx, input.goalId, options.as);
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'goal_not_editable');
  const values: Partial<typeof goalsGoal.$inferInsert> = {};
  const changes: AuditChange[] = [];
  if (input.visibility && input.visibility !== row.visibility) {
    const allowed = mayChangeVisibility({
      ownerKind: row.ownerKind,
      from: row.visibility,
      to: input.visibility,
      as: authority,
      holdsConfidential: await holdsConfidential(ctx, ownerFactsOfGoal(row)),
    });
    if (!allowed) throw refuse('no_access', 'widen_owner_only', ['visibility']);
    values.visibility = input.visibility;
    await validateAudienceChange(ctx, { ...row, visibility: input.visibility }, on);
  }
  const today = cycleToday(ctx, cycle);
  const level = values.visibility ?? row.visibility;
  if ((input.namedViewers?.length ?? 0) > 0 && level !== 'confidential') throw refuse('domain_rule_violated', 'named_viewers_confidential_only', ['namedViewers']);
  if (input.namedViewers != null || (row.visibility === 'confidential' && level !== 'confidential')) {
    const wanted = new Set(input.namedViewers ?? []);
    const facts = wanted.size ? await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [...wanted] }) : [];
    if (facts.length !== wanted.size) throw refuse('invalid_input', 'relationship_not_in_force', ['namedViewers']);
    const current = await ctx.tx.select().from(goalsNamedViewer).where(and(eq(goalsNamedViewer.organizationId, ctx.organization.id), eq(goalsNamedViewer.goalId, row.id), sql`${goalsNamedViewer.validTo} is null`));
    for (const member of current) {
      if (wanted.delete(member.relationshipId)) continue;
      await ctx.tx.update(goalsNamedViewer).set({ validTo: today }).where(eq(goalsNamedViewer.id, member.id));
      changes.push({ table: goalsNamedViewer, id: member.id, fields: [goalsNamedViewer.validTo] });
    }
    for (const member of facts.filter(fact => wanted.has(fact.relationshipId))) {
      const [added] = await ctx.tx.insert(goalsNamedViewer).values({ organizationId: ctx.organization.id, goalId: row.id, personId: member.personId, relationshipId: member.relationshipId, validFrom: today }).returning();
      changes.push({ table: goalsNamedViewer, id: added!.id, fields: [goalsNamedViewer.relationshipId, goalsNamedViewer.validFrom] });
    }
  }
  if (input.contributors) {
    const current = await ctx.tx.select().from(goalsContributor).where(and(
      eq(goalsContributor.organizationId, ctx.organization.id),
      eq(goalsContributor.goalId, row.id),
      sql`(${goalsContributor.validTo} is null or ${goalsContributor.validTo} > ${today})`,
    ));
    const keyOf = (item: { relationshipId?: Id | null; unitId?: Id | null }) => (item.relationshipId ? `r:${item.relationshipId}` : `u:${item.unitId}`);
    const wanted = new Map(input.contributors.map(item => ['relationshipId' in item ? `r:${item.relationshipId}` : `u:${item.unitId}`, item]));
    const ended = current.filter(item => !wanted.has(keyOf(item)));
    if (ended.length > 0) {
      await ctx.tx.update(goalsContributor).set({ validTo: today }).where(inArray(goalsContributor.id, ended.map(item => item.id)));
      for (const item of ended) changes.push({ table: goalsContributor, id: item.id, fields: [{ column: goalsContributor.validTo, to: today }] });
    }
    const have = new Set(current.map(keyOf));
    for (const [position, item] of [...wanted.values()].entries()) {
      if (have.has('relationshipId' in item ? `r:${item.relationshipId}` : `u:${item.unitId}`)) continue;
      let member: { relationshipId: Id | null; personId: Id | null; unitId: Id | null };
      if ('relationshipId' in item) {
        const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [item.relationshipId] });
        if (!facts) throw refuse('invalid_input', 'relationship_not_in_force', ['contributors', position]);
        if (item.relationshipId === row.ownerRelationshipId) throw refuse('invalid_input', 'owner_is_contributor', ['contributors', position]);
        if (row.ownerKind === 'relationship' && !(await hasPerformanceTrait(ctx, item.relationshipId, on))) {
          throw refuse('domain_rule_violated', 'no_performance_trait', ['contributors', position]);
        }
        member = { relationshipId: item.relationshipId, personId: facts.personId, unitId: null };
      }
      else {
        member = { relationshipId: null, personId: null, unitId: item.unitId };
      }
      const [added] = await ctx.tx.insert(goalsContributor).values({ organizationId: ctx.organization.id, goalId: row.id, ...member, validFrom: today }).returning({ id: goalsContributor.id });
      changes.push({ table: goalsContributor, id: added!.id, fields: [goalsContributor.relationshipId, goalsContributor.unitId, goalsContributor.validFrom] });
    }
  }
  if (input.reporters) {
    const lines = await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, row.id)));
    for (const [position, item] of input.reporters.entries()) {
      const line = lines.find(other => other.id === item.keyResultId);
      if (!line) throw refuse('invalid_input', 'unknown_key_result', ['reporters', position, 'keyResultId']);
      let personId: Id | null = null;
      if (item.relationshipId) {
        const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [item.relationshipId] });
        if (!facts) throw refuse('invalid_input', 'relationship_not_in_force', ['reporters', position, 'relationshipId']);
        if (row.ownerKind === 'relationship' && !(await hasPerformanceTrait(ctx, item.relationshipId, on))) {
          throw refuse('domain_rule_violated', 'no_performance_trait', ['reporters', position, 'relationshipId']);
        }
        personId = facts.personId;
      }
      if (line.reporterRelationshipId === item.relationshipId) continue;
      await ctx.tx.update(goalsKeyResult).set({ reporterRelationshipId: item.relationshipId, reporterPersonId: personId, reporterSince: item.relationshipId ? today : null, version: sql`${goalsKeyResult.version} + 1` })
        .where(eq(goalsKeyResult.id, line.id));
      changes.push({ table: goalsKeyResult, id: line.id, fields: [{ column: goalsKeyResult.reporterRelationshipId, from: line.reporterRelationshipId, to: item.relationshipId }] });
    }
  }
  const updated = await bump(ctx, row, values);
  await recordAuditEvent(ctx, {
    action: 'goals.goal.audience_changed',
    subject: subjectOf(updated),
    changes: [{ table: goalsGoal, id: row.id, fields: [{ column: goalsGoal.visibility, from: row.visibility, to: updated.visibility }] }, ...changes],
  });
  return updated;
}

export const draftGoal = defineCommand('goals.draftGoal', async (ctx, input: DraftGoalInput) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeDraft(ctx, input)).id);
});

export const editGoal = defineCommand('goals.editGoal', async (ctx, input: EditGoalInput) => {
  requireGoalsUser(ctx);
  const { outcome, row } = await writeEdit(ctx, input);
  return { outcome, goal: await goalDetailOf(ctx, row.id) };
});

export const activateGoal = defineCommand('goals.activateGoal', async (ctx, input: { goalId: Id }) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeActivation(ctx, input)).id);
});

export const acknowledgeGoal = defineCommand('goals.acknowledgeGoal', async (ctx, input: { goalId: Id; disagreement?: string }) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeAcknowledgement(ctx, input)).id);
});

export async function writeAcknowledgement(ctx: CommandContext, input: { goalId: Id; disagreement?: string }, options: WriteOptions = {}) {
  const { row, authority } = await forChange(ctx, input.goalId, options.as);
  const relationships = options.asRelationshipId ? [options.asRelationshipId] : (await accessContext(ctx)).relationshipIds;
  if (authority !== 'owner' || !row.ownerRelationshipId || !relationships.includes(row.ownerRelationshipId)) {
    throw refuse('no_access', 'acknowledgement_owner_only');
  }
  if (row.state !== 'active' || row.setBy !== 'manager' || row.acknowledgedAt) throw refuse('domain_rule_violated', 'goal_not_acknowledgeable');
  const disagreement = input.disagreement?.trim() || null;
  if (disagreement && disagreement.length > REASON_MAX) throw refuse('invalid_input', 'disagreement_length', ['disagreement']);
  const updated = await bump(ctx, row, { acknowledgedAt: ctx.clock.now(), disagreementNote: disagreement });
  await recordAuditEvent(ctx, {
    action: 'goals.goal.acknowledged',
    subject: subjectOf(row),
    changes: [{ table: goalsGoal, id: row.id, fields: [goalsGoal.acknowledgedAt, goalsGoal.disagreementNote] }],
  });
  return updated;
}

export const cancelGoal = defineCommand('goals.cancelGoal', async (ctx, input: CancelGoalInput) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeCancellation(ctx, input)).id);
});

export const reassignGoal = defineCommand('goals.reassignGoal', async (ctx, input: ReassignGoalInput) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeReassignment(ctx, input)).id);
});

export const manageAudience = defineCommand('goals.manageAudience', async (ctx, input: ManageAudienceInput) => {
  requireGoalsUser(ctx);
  return goalDetailOf(ctx, (await writeAudience(ctx, input)).id);
});
