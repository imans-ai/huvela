/**
 * Reorganizations (ADR 0015 item 5): a plan that changes the structure and the people in it on one
 * future date.
 *
 * A plan holds unit operations (create, rename, move, close), the people who change unit, reporting
 * mode or Cost Allocation, and head appointments. Drafts are unlimited. Its preview computes, from
 * the plan alone, the org chart before and after, the people who would be left in a closing unit,
 * every manager change, the access diff (who gains or loses a population; Grants on closing units
 * with a proposal to re-point them) and the relationships whose open approval steps would be
 * resolved again. Submitting revalidates it and opens its Approval Case (the approver named in
 * People settings, else HR); a unit may be in only one submitted plan at a time. Approval applies it
 * in the deciding transaction, revalidated once more: the structure operations through `org`, the
 * people as one Movement Batch, the heads through `management`, every row future-dated; a plan that
 * no longer holds goes back to draft instead, and a failure writes nothing. An applied plan may be
 * cancelled before its date. A planned Reorganization gives nobody any authority before it is
 * applied and its date has come.
 */
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { type StructureOperation, applyStructureOperations, cancelStructureOperations, lockOrganisationDesign, unitTree } from '../../../org';
import { cancelCase, managementChanged, openCase } from '../../../../kernel/approvals';
import type { Resolution } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { people } from '../../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { displayNames } from '../../identity/persons/names';
import { settingValue } from '../../identity/persons/settings';
import { authorizeAboutRelationship, relationshipPopulation } from '../../relationships/core/access';
import { factGroup } from '../../relationships/core/ports';
import { peopleRelationship } from '../../relationships/core/schema';
import { placementPeoplePort } from '../../relationships/placement/reads';
import { BATCH_CAPABILITY, applyBatch, findBatch, insertBatch, movementsOfBatch, revalidateBatch } from '../batches/batches';
import { type AccessDiff, type Placed, accessDiff } from '../batches/domain/access-diff';
import { unitGrants } from '../batches/impact';
import { appointPlanHead, cancelPlanAppointment, cancelPlanMovement } from './collaborators';
import {
  type ChartNode, type ChartUnit, type PlanIssue, type PlanOperation, type PlanStructure, type PlannedAppointment, type PlannedMove, chartAfter, closingUnits, conflictsWith,
  peopleLeft, planIssues, structureOf, unitsOfPlan,
} from './domain/plan';
import { HOLDING_STATES, type ReorganizationState, isEditable } from './domain/states';
import { needsOrgManage, refuse, reorganizationNotFound } from './errors';
import { reorganizationApplied, reorganizationCancelled } from './events';
import { REORGANIZATION_PERMISSION, REORGANIZATION_REQUEST_TYPE, reorganizationKind, reorganizationToday } from './kinds';
import { type PlanMove, peopleReorganization } from './schema';
import { ensureApproverRoute, reorganizationApproverSetting } from './settings';

export type ReorganizationRow = typeof peopleReorganization.$inferSelect;

/** An operation as a form sends it: a creation may leave its id to the plan. */
export type OperationInput
  = | (Omit<Extract<PlanOperation, { op: 'create' }>, 'newId'> & { readonly newId?: Id | null })
    | Exclude<PlanOperation, { op: 'create' }>;

export interface PlanReorganizationInput {
  /** The plan to change (a draft, with the version read); absent for a new plan. */
  readonly id?: Id | null;
  /** A chosen id for a new plan (the demo). */
  readonly newId?: Id | null;
  readonly name: string;
  readonly effectiveDate: LocalDate;
  readonly operations: readonly OperationInput[];
  readonly moves?: readonly PlanMove[];
  readonly appointments?: readonly PlannedAppointment[];
  /**
   * Everyone assigned to a unit on the plan's date moves to another (a unit closing into another):
   * expanded into one move per relationship when the draft is saved, beside `moves`.
   */
  readonly unitMoves?: readonly { readonly fromUnitId: Id; readonly toUnitId: Id }[];
  readonly note?: string | null;
}

export interface ReorganizationSummary {
  readonly id: Id;
  readonly name: string;
  readonly effectiveDate: LocalDate;
  readonly state: ReorganizationState;
  readonly operationCount: number;
  readonly moveCount: number;
  readonly unitIds: readonly Id[];
  readonly returnedFor: string | null;
  readonly createdAt: Instant;
  readonly appliedAt: Instant | null;
  readonly version: number;
}

export interface PersonRef {
  readonly relationshipId: Id;
  readonly displayName: string;
}

export interface MoveView extends PersonRef {
  readonly fromUnitId: Id | null;
  readonly toUnitId: Id | null;
  readonly changes: Readonly<Record<string, unknown>>;
}

export interface ManagerChange extends PersonRef {
  readonly before: PersonRef | null;
  readonly after: PersonRef | null;
}

export interface ReorganizationView extends ReorganizationSummary {
  readonly note: string | null;
  readonly operations: readonly PlanOperation[];
  readonly moves: readonly MoveView[];
  readonly appointments: readonly (PlannedAppointment & { readonly displayName: string })[];
  readonly batchId: Id | null;
  readonly approvalCaseId: Id | null;
  readonly cancelledAt: Instant | null;
  readonly cancelReason: string | null;
  readonly chart: { readonly before: readonly ChartUnit[]; readonly after: readonly ChartNode[]; readonly closed: readonly ChartUnit[] };
  /**
   * The chart on the plan's date as recorded (`before`) and as the plan would leave it (`after`,
   * closed units left out), each as nodes and parent-to-child edges, for the planner's canvas.
   */
  readonly structures: { readonly before: PlanStructure; readonly after: PlanStructure };
  readonly issues: readonly PlanIssue[];
  readonly peopleLeft: readonly (PersonRef & { readonly unitId: Id | null })[];
  /** `null` while manager resolution is not available. */
  readonly managerChanges: readonly ManagerChange[] | null;
  /** `null` when the viewer may not read Grants. */
  readonly accessDiff: AccessDiff | null;
  /** Relationships whose open approval steps by line manager or Unit Head are resolved again when the plan applies. */
  readonly reresolved: readonly Id[];
  readonly conflicts: readonly { readonly planId: Id; readonly name: string; readonly unitIds: readonly Id[] }[];
  /** The Person named in People settings to approve Reorganizations; `null`: HR approves. */
  readonly approver: { readonly personId: Id; readonly displayName: string } | null;
  readonly can: { readonly edit: boolean; readonly submit: boolean; readonly withdraw: boolean; readonly cancel: boolean };
}

// ---------------------------------------------------------------------------------------------
// Rows

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

function requireOrgManage(ctx: OperationContext): void {
  if (!ctx.can(REORGANIZATION_PERMISSION)) throw needsOrgManage();
}

const summaryOf = (row: ReorganizationRow): ReorganizationSummary => ({
  id: row.id,
  name: row.name,
  effectiveDate: row.effectiveDate,
  state: row.state,
  operationCount: row.operations.length,
  moveCount: row.moves.length,
  unitIds: row.unitIds,
  returnedFor: row.returnedFor,
  createdAt: row.createdAt,
  appliedAt: row.appliedAt,
  version: row.version,
});

export async function findReorganization(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ReorganizationRow> {
  const query = ctx.tx.select().from(peopleReorganization)
    .where(and(eq(peopleReorganization.organizationId, ctx.organization.id), eq(peopleReorganization.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw reorganizationNotFound();
  return row;
}

async function updatePlan(ctx: CommandContext, row: ReorganizationRow, values: Partial<typeof peopleReorganization.$inferInsert>): Promise<ReorganizationRow> {
  const [updated] = await ctx.tx.update(peopleReorganization).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleReorganization.organizationId, ctx.organization.id), eq(peopleReorganization.id, row.id)))
    .returning();
  return updated!;
}

/** The unit a move sends a relationship to, when it changes the assignment. */
const targetOf = (move: PlanMove): Id | null => (move.changes.assignment as { unitId?: Id | null } | undefined)?.unitId ?? null;

const movesOf = (row: Pick<ReorganizationRow, 'moves'>): PlannedMove[] => row.moves.map(move => ({ relationshipId: move.relationshipId, unitId: targetOf(move) }));

/** The plan's operations as `org` applies them; the creations first keep their chosen ids. */
function structureOperations(operations: readonly PlanOperation[]): StructureOperation[] {
  return operations.map((operation): StructureOperation => {
    switch (operation.op) {
      case 'create': {
        const base = { op: 'create' as const, ref: operation.ref, newId: operation.newId, name: operation.name, typeCode: operation.typeCode, defaultCostCentreId: operation.defaultCostCentreId ?? null, legalEntityId: operation.legalEntityId ?? null };
        return operation.parentRef !== undefined ? { ...base, parentRef: operation.parentRef } : { ...base, parentId: operation.parentId ?? null };
      }
      case 'move':
        return operation.parentRef !== undefined ? { op: 'move', unitId: operation.unitId, parentRef: operation.parentRef } : { op: 'move', unitId: operation.unitId, parentId: operation.parentId ?? null };
      case 'rename':
        return { op: 'rename', unitId: operation.unitId, name: operation.name };
      case 'close':
        return { op: 'close', unitId: operation.unitId };
    }
  });
}

// ---------------------------------------------------------------------------------------------
// What a plan is checked against

interface PlanContext {
  readonly before: ChartUnit[];
  /** The unit of every relationship of the units the plan touches, and of every person it moves, on its date. */
  readonly placement: Map<Id, Id | null>;
  readonly legalEntities: Map<Id, Id>;
  readonly personIds: Map<Id, Id>;
}

/** The chart on the plan's date, and where the people concerned sit then (as recorded, the plan aside). */
async function contextOf(ctx: OperationContext, plan: Pick<ReorganizationRow, 'effectiveDate' | 'operations' | 'moves' | 'appointments'>): Promise<PlanContext> {
  const on = plan.effectiveDate;
  const tree = await unitTree(ctx, { on });
  const before: ChartUnit[] = tree.units.map(unit => ({ id: unit.id, parentId: unit.parentId, name: unit.name, typeCode: unit.typeCode, legalEntityId: unit.legalEntityId }));
  const open = new Set(before.map(unit => unit.id));
  const scope = [...new Set([
    ...plan.operations.flatMap(operation => (operation.op === 'close' || operation.op === 'move' ? [operation.unitId] : [])),
    ...plan.appointments.map(appointment => appointment.unitId),
  ])].filter(id => open.has(id));
  const moved = plan.moves.map(move => move.relationshipId);
  const inScope = scope.length === 0
    ? []
    : await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
        .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), await placementPeoplePort.inUnitsWhere(ctx, { unitIds: scope, on, column: peopleRelationship.id })));
  const ids = [...new Set([...inScope.map(row => row.id), ...moved])];
  const rows = ids.length === 0
    ? []
    : await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId }).from(peopleRelationship)
        .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids)));
  const placement = new Map<Id, Id | null>();
  const assignment = factGroup('assignment');
  if (assignment && ids.length > 0) {
    const readings = await assignment.read(ctx, { relationshipIds: ids, date: on });
    for (const id of ids) {
      const reading = readings.get(id);
      placement.set(id, reading?.state === 'known' ? (reading.value as { unitId?: Id | null }).unitId ?? null : null);
    }
  }
  return {
    before,
    placement,
    legalEntities: new Map(rows.map(row => [row.id, row.legalEntityId])),
    personIds: new Map(rows.map(row => [row.id, row.personId])),
  };
}

/** The other plans holding units (submitted), with the units they share with this one. */
async function conflictsOf(ctx: OperationContext, plan: Pick<ReorganizationRow, 'id' | 'unitIds'>) {
  const others = await ctx.tx.select({ id: peopleReorganization.id, name: peopleReorganization.name, unitIds: peopleReorganization.unitIds }).from(peopleReorganization)
    .where(and(eq(peopleReorganization.organizationId, ctx.organization.id), inArray(peopleReorganization.state, [...HOLDING_STATES]), ne(peopleReorganization.id, plan.id)));
  const names = new Map(others.map(other => [other.id, other.name]));
  return conflictsWith(plan.unitIds, others).map(conflict => ({ ...conflict, name: names.get(conflict.planId) ?? '' }));
}

/** Everything that stops the plan now: its own rules, a date that has come, and other submitted plans on its units. */
async function issuesOf(ctx: OperationContext, plan: ReorganizationRow, context: PlanContext): Promise<PlanIssue[]> {
  const issues = planIssues({ before: context.before, operations: plan.operations, moves: movesOf(plan), appointments: plan.appointments, placement: context.placement });
  if (LocalDate.compare(plan.effectiveDate, reorganizationToday(ctx)) <= 0) issues.push({ rule: 'date_not_future', path: ['effectiveDate'] });
  for (const conflict of await conflictsOf(ctx, plan)) issues.push({ rule: 'unit_in_other_plan', path: ['units'], params: { plan: conflict.name, count: conflict.unitIds.length } });
  if (plan.operations.length === 0 && plan.moves.length === 0 && plan.appointments.length === 0) issues.push({ rule: 'plan_empty', path: [] });
  return issues;
}

// ---------------------------------------------------------------------------------------------
// Drafting

function normaliseOperations(input: readonly OperationInput[], previous: readonly PlanOperation[]): PlanOperation[] {
  const kept = new Map(previous.flatMap(operation => (operation.op === 'create' ? [[operation.ref, operation.newId] as const] : [])));
  return input.map((operation, index): PlanOperation => {
    if (operation.op !== 'create') return operation;
    const ref = operation.ref?.trim() || `unit-${index + 1}`;
    return { ...operation, ref, newId: operation.newId ?? kept.get(ref) ?? newId() };
  });
}

/** Checks the people a plan names: each inside the author's population and not themself; each once. */
async function checkPeople(ctx: OperationContext, moves: readonly PlanMove[], appointments: readonly PlannedAppointment[]): Promise<void> {
  const ids = [...new Set([...moves.map(move => move.relationshipId), ...appointments.map(appointment => appointment.relationshipId)])];
  if (ids.length === 0) return;
  const population = await relationshipPopulation(ctx, BATCH_CAPABILITY);
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids), population));
  if (rows.length !== ids.length) throw refuse('domain_rule_violated', 'outside_population', ['moves'], { count: ids.length - rows.length });
  for (const row of rows) {
    if (row.recordState !== 'confirmed') throw refuse('domain_rule_violated', 'relationship_not_confirmed', ['moves']);
    if (moves.some(move => move.relationshipId === row.id)) await authorizeAboutRelationship(ctx, { capability: BATCH_CAPABILITY, relationship: row, classes: ['employment'] });
  }
}

/** The moves of a plan with everyone of each `fromUnitId` (assigned to exactly that unit on the date) moved to its `toUnitId`, unless already moved by name. */
async function expandUnitMoves(ctx: OperationContext, on: LocalDate, moves: readonly PlanMove[], unitMoves: readonly { fromUnitId: Id; toUnitId: Id }[]): Promise<PlanMove[]> {
  const out = [...moves];
  const named = new Set(moves.map(move => move.relationshipId));
  const assignment = factGroup('assignment');
  for (const unitMove of unitMoves) {
    const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), await placementPeoplePort.inUnitsWhere(ctx, { unitIds: [unitMove.fromUnitId], on, column: peopleRelationship.id })));
    const ids = rows.map(row => row.id).filter(id => !named.has(id));
    const readings = assignment && ids.length > 0 ? await assignment.read(ctx, { relationshipIds: ids, date: on }) : new Map();
    for (const id of ids) {
      const reading = readings.get(id);
      if (reading?.state !== 'known' || (reading.value as { unitId?: Id }).unitId !== unitMove.fromUnitId) continue;
      out.push({ relationshipId: id, changes: { assignment: { unitId: unitMove.toUnitId } } });
      named.add(id);
    }
  }
  return out;
}

/**
 * Drafts a plan, or changes a draft (send the version read). The date must be ahead; findings do
 * not stop a draft, they stop its submission. A creation gets its id now, so people can be moved
 * into the unit it creates.
 */
export const planReorganization = defineCommand('people.planReorganization', async (ctx, input: PlanReorganizationInput): Promise<ReorganizationView> => {
  requireOrgManage(ctx);
  return savePlan(ctx, input);
});

/** Changes a draft plan (the route's form of `planReorganization`, with the plan's id in the path; send the version read). */
export const changeReorganization = defineCommand('people.changeReorganization', async (ctx, input: Omit<PlanReorganizationInput, 'id' | 'newId'> & { reorganizationId: Id }): Promise<ReorganizationView> => {
  requireOrgManage(ctx);
  const { reorganizationId, ...rest } = input;
  return savePlan(ctx, { ...rest, id: reorganizationId });
});

/**
 * The write path of `planReorganization`, for a caller that checked the Permission. The demo, which
 * seeds without a signed-in person, passes `checkAccess: false`.
 */
export async function savePlan(ctx: CommandContext, input: PlanReorganizationInput, options: { checkAccess?: boolean } = {}): Promise<ReorganizationView> {
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'name_required', ['name']);
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  if (LocalDate.compare(effectiveDate, reorganizationToday(ctx)) <= 0) throw refuse('invalid_input', 'date_not_future', ['effectiveDate']);
  const appointments = input.appointments ?? [];
  const moves = await expandUnitMoves(ctx, effectiveDate, input.moves ?? [], input.unitMoves ?? []);
  if (options.checkAccess ?? true) await checkPeople(ctx, moves, appointments);
  const previous = input.id ? await findReorganization(ctx, input.id, { lock: true }) : null;
  if (previous) {
    ctx.expectVersion(previous.version);
    if (!isEditable(previous.state)) throw refuse('domain_rule_violated', 'plan_not_editable', null, { state: previous.state });
  }
  const operations = normaliseOperations(input.operations, previous?.operations ?? []);
  const values = {
    name,
    effectiveDate,
    operations,
    moves,
    appointments,
    unitIds: unitsOfPlan(operations, appointments),
    note: input.note?.trim() || null,
    returnedFor: null,
  };
  let row: ReorganizationRow;
  if (previous) {
    row = await updatePlan(ctx, previous, values);
    await recordAuditEvent(ctx, {
      action: 'people.reorganization.changed',
      subject: { kind: reorganizationKind, id: row.id },
      changes: [{ table: peopleReorganization, id: row.id, fields: [peopleReorganization.effectiveDate, peopleReorganization.operations, peopleReorganization.moves, peopleReorganization.appointments] }],
    });
  }
  else {
    const id = input.newId ?? newId();
    const [inserted] = await ctx.tx.insert(peopleReorganization).values({ id, organizationId: ctx.organization.id, state: 'draft', requestedBy: actorOf(ctx), ...values }).returning();
    row = inserted!;
    await recordAuditEvent(ctx, {
      action: 'people.reorganization.drafted',
      subject: { kind: reorganizationKind, id },
      changes: [{ table: peopleReorganization, id, fields: [peopleReorganization.name, peopleReorganization.effectiveDate, peopleReorganization.state, peopleReorganization.operations] }],
    });
  }
  return viewOf(ctx, row);
}

// ---------------------------------------------------------------------------------------------
// Submission, decision and cancellation

/**
 * Submits a draft: revalidated (its rules, a date still ahead, no unit in another submitted plan),
 * then its Approval Case opened with the approver named in People settings, else HR.
 */
export const submitReorganization = defineCommand('people.submitReorganization', async (ctx, input: { reorganizationId: Id }): Promise<ReorganizationSummary> => {
  requireOrgManage(ctx);
  return submitPlan(ctx, input.reorganizationId);
});

/**
 * The write path of `submitReorganization` (it compares the version the caller read), for a
 * caller that checked the Permission. The demo, which seeds without a signed-in person, passes
 * `checkAccess: false`.
 */
export async function submitPlan(ctx: CommandContext, reorganizationId: Id, options: { checkAccess?: boolean } = {}): Promise<ReorganizationSummary> {
  await lockOrganisationDesign(ctx);
  const plan = await findReorganization(ctx, reorganizationId, { lock: true });
  ctx.expectVersion(plan.version);
  if (plan.state !== 'draft') throw refuse('domain_rule_violated', 'plan_not_draft', null, { state: plan.state });
  if (options.checkAccess ?? true) await checkPeople(ctx, plan.moves, plan.appointments);
  const context = await contextOf(ctx, plan);
  const issues = await issuesOf(ctx, plan, context);
  if (issues.length > 0) throw refuse('domain_rule_violated', 'plan_has_issues', null, { count: issues.length, first: issues[0]!.rule });
  // The case is about everyone the plan concerns (people in the units it touches, people it moves,
  // heads it appoints): HR decides when one Grant covers them all.
  const members = [...new Set([...context.placement.keys(), ...plan.appointments.map(appointment => appointment.relationshipId)])];
  if (members.length === 0) throw refuse('domain_rule_violated', 'plan_concerns_nobody');
  await ensureApproverRoute(ctx);
  const opened = await openCase(ctx, {
    requestType: REORGANIZATION_REQUEST_TYPE,
    subject: { kind: reorganizationKind, id: plan.id },
    revision: String(plan.version),
    facts: { units: plan.unitIds.length + plan.operations.filter(operation => operation.op === 'create').length, people: plan.moves.length },
    members,
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'plan_not_coverable');
  const updated = await updatePlan(ctx, plan, { state: 'pending', approvalCaseId: opened.caseId, returnedFor: null });
  await recordAuditEvent(ctx, {
    action: 'people.reorganization.submitted',
    subject: { kind: reorganizationKind, id: plan.id },
    changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: 'pending' }, peopleReorganization.approvalCaseId] }],
  });
  return summaryOf(updated);
}

/** Withdraws a draft or a submitted plan (its case is cancelled). */
export const withdrawReorganization = defineCommand('people.withdrawReorganization', async (ctx, input: { reorganizationId: Id; reason: string }): Promise<ReorganizationSummary> => {
  requireOrgManage(ctx);
  const plan = await findReorganization(ctx, input.reorganizationId, { lock: true });
  ctx.expectVersion(plan.version);
  if (plan.state !== 'draft' && plan.state !== 'pending') throw refuse('domain_rule_violated', 'plan_not_withdrawable', null, { state: plan.state });
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const updated = await updatePlan(ctx, plan, { state: 'withdrawn' });
  if (plan.state === 'pending' && plan.approvalCaseId) await cancelCase(ctx, { caseId: plan.approvalCaseId, reason });
  await recordAuditEvent(ctx, {
    action: 'people.reorganization.withdrawn',
    subject: { kind: reorganizationKind, id: plan.id },
    reason,
    changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: 'withdrawn' }] }],
  });
  return summaryOf(updated);
});

/**
 * Applies an approved plan in the deciding transaction, revalidated once more: a plan that no
 * longer holds (its date came, a unit closed meanwhile) goes back to draft, saying why. Otherwise,
 * all or none: the structure operations other than closures; the people as one Movement Batch (its
 * rows laid over each person's values, validated, applied); the head appointments; the closures,
 * once nobody points at the closing units; `people.management.changed.v1` (the approvals module
 * re-resolves open steps on the date) and `people.reorganization.applied.v1`.
 */
async function applyPlan(ctx: CommandContext, plan: ReorganizationRow): Promise<void> {
  const issues = await issuesOf(ctx, plan, await contextOf(ctx, plan));
  if (issues.length > 0) {
    await updatePlan(ctx, plan, { state: 'draft', returnedFor: issues[0]!.rule });
    await recordAuditEvent(ctx, {
      action: 'people.reorganization.returned_invalid',
      subject: { kind: reorganizationKind, id: plan.id },
      changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: 'draft' }, peopleReorganization.returnedFor] }],
    });
    return;
  }
  const on = plan.effectiveDate;
  const reason = `Reorganization: ${plan.name}`;
  const operations = structureOperations(plan.operations);
  const changes = operations.filter(operation => operation.op !== 'close');
  const closures = operations.filter(operation => operation.op === 'close');
  let created: Readonly<Record<string, Id>> = {};
  if (changes.length > 0) created = (await applyStructureOperations(ctx, { effectiveDate: on, operations: changes, reason })).created;
  let batchId: Id | null = null;
  if (plan.moves.length > 0) {
    const batch = await insertBatch(ctx, {
      type: 'transfer',
      effectiveDate: on,
      reasonCode: 'reorganization',
      source: 'reorganization',
      reorganizationId: plan.id,
      rows: plan.moves.map(move => ({ relationshipId: move.relationshipId, changes: move.changes })),
      merge: true,
    });
    const { errors } = await revalidateBatch(ctx, batch);
    if (errors > 0) throw refuse('domain_rule_violated', 'moves_have_errors', null, { count: errors });
    await applyBatch(ctx, await findBatch(ctx, batch.id, { lock: true }), { strict: true });
    batchId = batch.id;
  }
  const appointmentIds: Record<string, Id> = {};
  for (const appointment of plan.appointments) {
    appointmentIds[appointment.unitId] = await appointPlanHead(ctx, { unitId: appointment.unitId, relationshipId: appointment.relationshipId, from: on });
  }
  if (closures.length > 0) await applyStructureOperations(ctx, { effectiveDate: on, operations: closures, reason });
  const createdIds = Object.values(created);
  const closed = closingUnits(plan.operations);
  await publish(ctx, managementChanged, {
    subject: { kind: reorganizationKind, id: plan.id },
    data: { effectiveDate: on, unitIds: [...new Set([...plan.unitIds, ...createdIds])], relationshipIds: plan.moves.map(move => move.relationshipId) },
  });
  await publish(ctx, reorganizationApplied, {
    subject: { kind: reorganizationKind, id: plan.id },
    data: { reorganizationId: plan.id, effectiveDate: on, unitIds: [...plan.unitIds], createdUnitIds: createdIds, closedUnitIds: closed, batchId },
  });
  await updatePlan(ctx, plan, { state: 'applied', appliedAt: ctx.clock.now(), batchId, created, appointmentIds, returnedFor: null });
  await recordAuditEvent(ctx, {
    action: 'people.reorganization.applied',
    subject: { kind: reorganizationKind, id: plan.id },
    changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: 'applied' }, peopleReorganization.batchId] }],
  });
}

/** The Reorganization Request Type's effect, in the deciding transaction. A case that is not the plan's current one is left alone. */
export async function resolveReorganization(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const plan = await findReorganization(ctx, resolution.subject.id, { lock: true });
  if (plan.approvalCaseId !== resolution.caseId || plan.state !== 'pending') return;
  if (resolution.state === 'approved') {
    await applyPlan(ctx, plan);
    return;
  }
  const next: ReorganizationState = resolution.state === 'rejected' ? 'rejected' : resolution.state === 'returned' ? 'draft' : 'withdrawn';
  await updatePlan(ctx, plan, { state: next });
  await recordAuditEvent(ctx, {
    action: `people.reorganization.${next === 'draft' ? 'returned' : next}`,
    subject: { kind: reorganizationKind, id: plan.id },
    changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: next }] }],
  });
}

/**
 * Cancels an applied plan before its date, all or none: its Movements are cancelled (their future
 * rows with them), its head appointments cancelled, then its structure operations (closed units open
 * again, renames and moves undone, created units left without a version).
 */
export const cancelReorganization = defineCommand('people.cancelReorganization', async (ctx, input: { reorganizationId: Id; reason: string }): Promise<ReorganizationSummary> => {
  requireOrgManage(ctx);
  const plan = await findReorganization(ctx, input.reorganizationId, { lock: true });
  ctx.expectVersion(plan.version);
  if (plan.state !== 'applied') throw refuse('domain_rule_violated', 'plan_not_applied', null, { state: plan.state });
  if (LocalDate.compare(plan.effectiveDate, reorganizationToday(ctx)) <= 0) throw refuse('domain_rule_violated', 'plan_already_effective', null, { date: plan.effectiveDate });
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (plan.batchId) {
    const batch = await findBatch(ctx, plan.batchId, { lock: true });
    for (const movement of await movementsOfBatch(ctx, batch)) {
      if (movement.state === 'applied') await cancelPlanMovement(ctx, movement, reason);
    }
  }
  for (const appointmentId of Object.values(plan.appointmentIds)) {
    await cancelPlanAppointment(ctx, { appointmentId, on: plan.effectiveDate, reason });
  }
  if (plan.operations.length > 0) {
    await cancelStructureOperations(ctx, { effectiveDate: plan.effectiveDate, operations: structureOperations(plan.operations), created: plan.created, reason });
  }
  const unitIds = [...new Set([...plan.unitIds, ...Object.values(plan.created)])];
  await publish(ctx, managementChanged, {
    subject: { kind: reorganizationKind, id: plan.id },
    data: { effectiveDate: plan.effectiveDate, unitIds, relationshipIds: plan.moves.map(move => move.relationshipId) },
  });
  await publish(ctx, reorganizationCancelled, { subject: { kind: reorganizationKind, id: plan.id }, data: { reorganizationId: plan.id, effectiveDate: plan.effectiveDate, unitIds } });
  const updated = await updatePlan(ctx, plan, { state: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: reason });
  await recordAuditEvent(ctx, {
    action: 'people.reorganization.cancelled',
    subject: { kind: reorganizationKind, id: plan.id },
    reason,
    changes: [{ table: peopleReorganization, id: plan.id, fields: [{ column: peopleReorganization.state, from: plan.state, to: 'cancelled' }] }],
  });
  return summaryOf(updated);
});

// ---------------------------------------------------------------------------------------------
// Preview

/** The manager each relationship has on the plan's date, before (as recorded) and after (as the plan would leave it). */
async function managerChangesOf(ctx: OperationContext, plan: ReorganizationRow, context: PlanContext, after: readonly ChartNode[]): Promise<{ relationshipId: Id; before: Id | null; after: Id | null }[] | null> {
  const on = plan.effectiveDate;
  const ids = [...context.placement.keys()];
  if (ids.length === 0) return [];
  const lines = factGroup('reporting_line');
  const readings = lines ? await lines.read(ctx, { relationshipIds: ids, date: on }) : new Map();
  const parents = new Map(after.map(unit => [unit.id, unit.parentId]));
  const appointed = new Map(plan.appointments.map(appointment => [appointment.unitId, appointment.relationshipId]));
  const created = new Set(plan.operations.flatMap(operation => (operation.op === 'create' ? [operation.newId] : [])));
  const moves = new Map(plan.moves.map(move => [move.relationshipId, move]));
  const heads = new Map<Id, Id | null>();
  const port = people(ctx);
  async function headOf(unitId: Id): Promise<Id | null> {
    if (appointed.has(unitId)) return appointed.get(unitId)!;
    if (created.has(unitId)) return null;
    if (!heads.has(unitId)) heads.set(unitId, await port.unitHead(ctx, { unitId, on }));
    return heads.get(unitId) ?? null;
  }
  const out: { relationshipId: Id; before: Id | null; after: Id | null }[] = [];
  try {
    for (const id of ids) {
      const before = (await port.managerOf(ctx, { relationshipId: id, on })).relationshipId;
      const reading = readings.get(id);
      const held = reading?.state === 'known' ? reading.value as { mode?: string; managerRelationshipId?: Id | null } : {};
      const move = moves.get(id);
      const line = { ...held, ...((move?.changes.reporting_line as { mode?: string; managerRelationshipId?: Id | null } | undefined) ?? {}) };
      let manager: Id | null = null;
      if (line.mode === 'explicit') manager = line.managerRelationshipId ?? null;
      else {
        let unit: Id | null | undefined = (move ? targetOf(move) : null) ?? context.placement.get(id) ?? null;
        const seen = new Set<Id>();
        while (unit && !seen.has(unit) && manager === null) {
          seen.add(unit);
          const head = await headOf(unit);
          if (head && head !== id) manager = head;
          unit = parents.get(unit) ?? null;
        }
      }
      if (before !== manager) out.push({ relationshipId: id, before, after: manager });
    }
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return null;
    throw error;
  }
  return out;
}

/** The preview of a plan: the chart before and after, the people left, manager changes, the access diff, conflicts and issues. */
export async function viewOf(ctx: OperationContext, plan: ReorganizationRow): Promise<ReorganizationView> {
  const context = await contextOf(ctx, plan);
  const after = chartAfter(context.before, plan.operations);
  const closing = closingUnits(plan.operations);
  const moves = movesOf(plan);
  const left = peopleLeft(closing, context.placement, moves);
  const managers = await managerChangesOf(ctx, plan, context, after.units);
  const grants = await unitGrants(ctx);
  const placedAfter = new Map(context.placement);
  for (const move of moves) {
    if (move.unitId) placedAfter.set(move.relationshipId, move.unitId);
  }
  const side = (placement: ReadonlyMap<Id, Id | null>): Map<Id, Placed> => new Map([...placement].flatMap(([id, unitId]) => {
    const legalEntityId = context.legalEntities.get(id);
    return legalEntityId ? [[id, { unitId, legalEntityId }] as const] : [];
  }));
  const diff = grants === null
    ? null
    : accessDiff({
        grants,
        before: { parents: new Map(context.before.map(unit => [unit.id, unit.parentId])), placement: side(context.placement) },
        after: { parents: new Map(after.units.map(unit => [unit.id, unit.parentId])), placement: side(placedAfter) },
        closingUnitIds: closing,
      });
  const managerIds = (managers ?? []).flatMap(change => [change.before, change.after]).filter((id): id is Id => id !== null);
  const relationshipIds = [...new Set([...context.placement.keys(), ...plan.appointments.map(appointment => appointment.relationshipId), ...managerIds])];
  const persons = new Map(context.personIds);
  const missing = relationshipIds.filter(id => !persons.has(id));
  if (missing.length > 0) {
    const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, missing)));
    for (const row of rows) persons.set(row.id, row.personId);
  }
  const approverId = await settingValue(ctx, reorganizationApproverSetting) as Id | null;
  const names = await displayNames(ctx, { personIds: [...new Set([...persons.values(), ...(approverId ? [approverId] : [])])], purpose: 'everyday' });
  const ref = (id: Id | null): PersonRef | null => (id === null ? null : { relationshipId: id, displayName: names.get(persons.get(id) ?? ('' as Id)) ?? '' });
  const issues = isEditable(plan.state) || plan.state === 'pending' ? await issuesOf(ctx, plan, context) : [];
  const future = LocalDate.compare(plan.effectiveDate, reorganizationToday(ctx)) > 0;
  return {
    ...summaryOf(plan),
    note: plan.note,
    operations: plan.operations,
    moves: plan.moves.map(move => ({ ...ref(move.relationshipId)!, fromUnitId: context.placement.get(move.relationshipId) ?? null, toUnitId: targetOf(move), changes: move.changes })),
    appointments: plan.appointments.map(appointment => ({ ...appointment, displayName: ref(appointment.relationshipId)!.displayName })),
    batchId: plan.batchId,
    approvalCaseId: plan.approvalCaseId,
    cancelledAt: plan.cancelledAt,
    cancelReason: plan.cancelReason,
    chart: { before: context.before, after: after.units, closed: after.closed },
    structures: { before: structureOf(context.before), after: structureOf(after.units) },
    issues,
    peopleLeft: left.map(id => ({ ...ref(id)!, unitId: context.placement.get(id) ?? null })),
    managerChanges: managers === null ? null : managers.map(change => ({ ...ref(change.relationshipId)!, before: ref(change.before), after: ref(change.after) })),
    accessDiff: diff,
    reresolved: (managers ?? []).map(change => change.relationshipId),
    conflicts: await conflictsOf(ctx, plan),
    approver: approverId ? { personId: approverId, displayName: names.get(approverId) ?? '' } : null,
    can: {
      edit: isEditable(plan.state),
      submit: plan.state === 'draft' && issues.length === 0,
      withdraw: plan.state === 'draft' || plan.state === 'pending',
      cancel: plan.state === 'applied' && future,
    },
  };
}

/** A plan with its preview (needs `huvela.org.manage`). */
export const reorganizationDetail = defineQuery('people.reorganization', async (ctx, input: { reorganizationId: Id }): Promise<ReorganizationView> => {
  requireOrgManage(ctx);
  return viewOf(ctx, await findReorganization(ctx, input.reorganizationId));
});

/** The Organization's plans, newest first (needs `huvela.org.manage`). */
export const listReorganizations = defineQuery('people.reorganizations', async (ctx, input: { state?: ReorganizationState | null }): Promise<ReorganizationSummary[]> => {
  requireOrgManage(ctx);
  const rows = await ctx.tx.select().from(peopleReorganization)
    .where(and(eq(peopleReorganization.organizationId, ctx.organization.id), ...(input.state ? [eq(peopleReorganization.state, input.state)] : [])))
    .orderBy(desc(peopleReorganization.createdAt))
    .limit(200);
  return rows.map(summaryOf);
});
