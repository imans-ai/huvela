/**
 * Goal Cycles: `saveCycle` creates a cycle (no `id`) or changes one (send the version read);
 * `cycles` and `cycle` read them with their phase today.
 *
 * Hidden: the phase arithmetic over the cycle's own time zone, the settings' defaults, the parent's
 * containment in time and the refusal of a chain that loops, the scope checked against `org` and
 * the employer structure, and the refusal of new dates that would leave a goal outside the cycle.
 * Nothing rolls up from a child cycle to its parent.
 */
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { getUnit, resolveStructure } from '../../org';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { goalsGoal } from '../plans/schema';
import {
  type CyclePhase, type CycleScopeKind, type CycleSettings, type CycleState, DEFAULT_SETTINGS, contains, cycleProblems, phaseOn,
} from './domain/cycle';
import { GOALS_MANAGE, GOALS_USE, goalCycleKind, noPermission, notFound, refuse, requirePermission } from './kinds';
import { goalsCycle } from './schema';

import { readGoalSettings } from './settings';

export type CycleRow = typeof goalsCycle.$inferSelect;

/** Whom a cycle is for: the Organization, a unit with its descendants, or a Legal Entity. */
export type CycleScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'org_unit'; readonly unitId: Id }
    | { readonly kind: 'legal_entity'; readonly legalEntityId: Id };

export interface SaveCycleInput {
  /** Absent: a new cycle. */
  readonly id?: Id | null;
  readonly code: string;
  readonly name: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly parentId?: Id | null;
  readonly scope: CycleScope;
  readonly timeZone: TimeZone;
  readonly planLockOn: LocalDate;
  readonly closingOpensOn: LocalDate;
  /** Omitted settings keep their defaults (a new cycle) or their current value. */
  readonly settings?: Partial<CycleSettings>;
}

export interface CycleView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly parentId: Id | null;
  readonly parentName: string | null;
  readonly scope: { readonly kind: CycleScopeKind; readonly unitId: Id | null; readonly legalEntityId: Id | null; readonly label: string | null };
  readonly timeZone: TimeZone;
  readonly planLockOn: LocalDate;
  readonly closingOpensOn: LocalDate;
  readonly settings: CycleSettings;
  readonly state: CycleState;
  /** Today, in the cycle's time zone. */
  readonly phase: CyclePhase;
  readonly version: number;
}

/** "Today" for a cycle: the date in its own time zone. */
export const cycleToday = (ctx: OperationContext, cycle: Pick<CycleRow, 'timeZone'>): LocalDate => today(ctx.clock, cycle.timeZone);

/** One cycle of the Organization, or `null`; `lock` takes the row for a change. */
export async function findCycle(ctx: OperationContext, id: Id, options: { readonly lock?: boolean } = {}): Promise<CycleRow | null> {
  const query = ctx.tx.select().from(goalsCycle).where(and(eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The cycle of a goal or a plan, which must exist. */
export async function requireCycle(ctx: OperationContext, id: Id, options: { readonly lock?: boolean } = {}): Promise<CycleRow> {
  const row = await findCycle(ctx, id, options);
  if (!row) throw notFound('goal_cycle');
  return row;
}

/** The phase of a cycle today, in its time zone. */
export const phaseToday = (ctx: OperationContext, cycle: CycleRow): CyclePhase => phaseOn(cycle, cycleToday(ctx, cycle));

async function checkScope(ctx: OperationContext, scope: CycleScope, on: LocalDate): Promise<void> {
  if (scope.kind === 'org_unit') {
    try {
      await getUnit(ctx, { id: scope.unitId, on });
    }
    catch {
      throw refuse('invalid_input', 'unknown_unit', ['scope', 'unitId']);
    }
  }
  if (scope.kind === 'legal_entity') {
    try {
      await getLegalEntity(ctx, { id: scope.legalEntityId });
    }
    catch {
      throw refuse('invalid_input', 'unknown_legal_entity', ['scope', 'legalEntityId']);
    }
  }
}

/** The parent of a cycle: it exists, contains the cycle in time and does not lead back to it. */
async function checkParent(ctx: OperationContext, input: { readonly id: Id | null; readonly parentId: Id; readonly startsOn: LocalDate; readonly endsOn: LocalDate }): Promise<void> {
  const parent = await findCycle(ctx, input.parentId);
  if (!parent) throw refuse('invalid_input', 'unknown_parent_cycle', ['parentId']);
  if (!contains(parent, input)) throw refuse('invalid_input', 'parent_does_not_contain', ['parentId']);
  const seen = new Set<Id>();
  for (let current: CycleRow | null = parent; current; current = current.parentCycleId ? await findCycle(ctx, current.parentCycleId) : null) {
    if (current.id === input.id || seen.has(current.id)) throw refuse('invalid_input', 'parent_cycle_loop', ['parentId']);
    seen.add(current.id);
  }
}

/** The settings of a cycle: the given ones over the current (or default) ones, each checked. */
function settingsOf(current: CycleSettings, given: Partial<CycleSettings> | undefined): CycleSettings {
  return { ...DEFAULT_SETTINGS, ...current, ...given };
}

/** Saves a cycle with every rule; the command and the demo come here. */
export async function writeCycle(ctx: CommandContext, input: SaveCycleInput & { readonly newId?: Id }): Promise<CycleRow> {
  const existing = input.id ? await findCycle(ctx, input.id, { lock: true }) : null;
  if (input.id && !existing) throw notFound('goal_cycle');
  if (existing) ctx.expectVersion(existing.version);
  if (existing?.state === 'closed') throw refuse('domain_rule_violated', 'cycle_closed');
  const settings = settingsOf(existing?.settings ?? (await readGoalSettings(ctx)).cycleDefaults, input.settings);
  const values = {
    code: input.code.trim(),
    name: input.name.trim(),
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    planLockOn: input.planLockOn,
    closingOpensOn: input.closingOpensOn,
    settings,
  };
  const [problem] = cycleProblems(values);
  if (problem) throw refuse('invalid_input', problem.rule, problem.field.split('.'));
  const timeZone = TimeZone.parse(input.timeZone);
  await checkScope(ctx, input.scope, input.startsOn);
  if (input.parentId) await checkParent(ctx, { id: existing?.id ?? null, parentId: input.parentId, startsOn: input.startsOn, endsOn: input.endsOn });
  const taken = await ctx.tx.select({ id: goalsCycle.id }).from(goalsCycle)
    .where(and(eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.code, values.code), existing ? ne(goalsCycle.id, existing.id) : sql`true`));
  if (taken.length > 0) throw refuse('invalid_input', 'cycle_code_taken', ['code']);
  if (existing) {
    // A goal's own dates fall inside its cycle: new dates may not leave one outside.
    const outside = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal)
      .where(and(
        eq(goalsGoal.organizationId, ctx.organization.id),
        eq(goalsGoal.cycleId, existing.id),
        ne(goalsGoal.state, 'cancelled'),
        or(sql`${goalsGoal.startsOn} < ${input.startsOn}`, sql`${goalsGoal.dueOn} > ${input.endsOn}`),
      ))
      .limit(1);
    if (outside.length > 0) throw refuse('domain_rule_violated', 'goals_outside_cycle', ['startsOn']);
  }
  const row = {
    ...values,
    parentCycleId: input.parentId ?? null,
    scopeKind: input.scope.kind,
    scopeUnitId: input.scope.kind === 'org_unit' ? input.scope.unitId : null,
    scopeLegalEntityId: input.scope.kind === 'legal_entity' ? input.scope.legalEntityId : null,
    timeZone,
  };
  if (!existing) {
    const [created] = await ctx.tx.insert(goalsCycle).values({ ...(input.newId ? { id: input.newId } : {}), organizationId: ctx.organization.id, ...row }).returning() as [CycleRow];
    await recordAuditEvent(ctx, {
      action: 'goals.cycle.created',
      subject: { kind: goalCycleKind, id: created.id },
      changes: [{ table: goalsCycle, id: created.id, fields: [goalsCycle.code, goalsCycle.name, goalsCycle.startsOn, goalsCycle.endsOn, goalsCycle.planLockOn, goalsCycle.closingOpensOn, goalsCycle.scopeKind] }],
    });
    return created;
  }
  const [updated] = await ctx.tx.update(goalsCycle).set({ ...row, version: existing.version + 1 })
    .where(eq(goalsCycle.id, existing.id)).returning() as [CycleRow];
  await recordAuditEvent(ctx, {
    action: 'goals.cycle.changed',
    subject: { kind: goalCycleKind, id: updated.id },
    changes: [{
      table: goalsCycle,
      id: updated.id,
      fields: [
        { column: goalsCycle.name, from: existing.name, to: updated.name },
        { column: goalsCycle.startsOn, from: existing.startsOn, to: updated.startsOn },
        { column: goalsCycle.endsOn, from: existing.endsOn, to: updated.endsOn },
        { column: goalsCycle.planLockOn, from: existing.planLockOn, to: updated.planLockOn },
        { column: goalsCycle.closingOpensOn, from: existing.closingOpensOn, to: updated.closingOpensOn },
      ],
    }],
  });
  return updated;
}

/** The views of some cycles, with the labels of their scopes and parents. */
export async function cycleViews(ctx: OperationContext, rows: readonly CycleRow[]): Promise<CycleView[]> {
  if (rows.length === 0) return [];
  const on = today(ctx.clock, TimeZone.utc);
  const unitIds = [...new Set(rows.flatMap(row => (row.scopeUnitId ? [row.scopeUnitId] : [])))];
  const units: Readonly<Record<Id, { readonly label: string | null }>> = unitIds.length > 0 ? (await resolveStructure(ctx, { on, unitIds })).units : {};
  const entities = new Map<Id, string>();
  for (const id of new Set(rows.flatMap(row => (row.scopeLegalEntityId ? [row.scopeLegalEntityId] : [])))) {
    entities.set(id, (await getLegalEntity(ctx, { id })).displayName);
  }
  const parentIds = [...new Set(rows.flatMap(row => (row.parentCycleId ? [row.parentCycleId] : [])))];
  const parents = parentIds.length === 0
    ? new Map<Id, string>()
    : new Map((await ctx.tx.select({ id: goalsCycle.id, name: goalsCycle.name }).from(goalsCycle)
        .where(and(eq(goalsCycle.organizationId, ctx.organization.id), inArray(goalsCycle.id, parentIds)))).map(row => [row.id, row.name]));
  return rows.map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    parentId: row.parentCycleId,
    parentName: row.parentCycleId ? parents.get(row.parentCycleId) ?? null : null,
    scope: {
      kind: row.scopeKind,
      unitId: row.scopeUnitId,
      legalEntityId: row.scopeLegalEntityId,
      label: row.scopeUnitId ? units[row.scopeUnitId]?.label ?? null : row.scopeLegalEntityId ? entities.get(row.scopeLegalEntityId) ?? null : null,
    },
    timeZone: row.timeZone,
    planLockOn: row.planLockOn,
    closingOpensOn: row.closingOpensOn,
    settings: { ...DEFAULT_SETTINGS, ...row.settings },
    state: row.state,
    phase: phaseToday(ctx, row),
    version: row.version,
  }));
}

function requireReader(ctx: OperationContext): void {
  if (!ctx.can(GOALS_USE) && !ctx.can(GOALS_MANAGE)) throw noPermission(GOALS_USE);
}

/** Creates a cycle (no `id`, send an idempotency key) or changes one (send the version read); a Goals Steward's. */
export const saveCycle = defineCommand('goals.saveCycle', async (ctx, input: SaveCycleInput): Promise<CycleView> => {
  requirePermission(ctx, GOALS_MANAGE);
  const row = await writeCycle(ctx, input);
  return (await cycleViews(ctx, [row]))[0]!;
});

/** Every cycle of the Organization, the latest first, with its phase today. */
export const cycles = defineQuery('goals.cycles', async (ctx, _input: Record<string, never>): Promise<CycleView[]> => {
  requireReader(ctx);
  const rows = await ctx.tx.select().from(goalsCycle).where(eq(goalsCycle.organizationId, ctx.organization.id))
    .orderBy(sql`${goalsCycle.startsOn} desc`, asc(goalsCycle.code));
  return cycleViews(ctx, rows);
});

/** One cycle. */
export const cycle = defineQuery('goals.cycle', async (ctx, input: { id: Id }): Promise<CycleView> => {
  requireReader(ctx);
  return (await cycleViews(ctx, [await requireCycle(ctx, input.id)]))[0]!;
});
