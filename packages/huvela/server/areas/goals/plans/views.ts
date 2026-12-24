/**
 * What the reads return about a goal: a card for lists and the
 * shared detail, in the projection the visibility rule gave the viewer. The colleague projection
 * carries the definition, the Key Result values and progress and the declared status until the
 * cycle reaches closing, then the definition alone; never Contributors, notes or what the viewer
 * may do.
 *
 * Progress is computed here, by the pure progress function, from the Readings of the Key Results
 * that the updates group's measures say still stand, with the declared status and Stale.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { resolveStructure } from '../../org';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { type CycleRow, cycleToday, phaseToday } from '../cycles/cycles';
import { latestResults } from '../closing/evidence';
import type { CyclePhase } from '../cycles/domain/cycle';
import { goalsCycle } from '../cycles/schema';
import { goalMeasures } from '../updates/measures';
import { authorityOver } from './authority';
import { baselineOf, revisionsOf } from './definitions';
import type {
  Ambition, Bound, Direction, GoalState, GoalStatus, KeyResultKind, KeyResultSource, KeyResultState, Milestone, ObservationCadence, OwnerKind, Preset, SetBy,
  Visibility,
} from './domain/model';
import type { Pace, ProgressLine } from './domain/progress';
import { evaluateGoal } from './measurement';
import { colleagueProjection } from './domain/visibility';
import { ownerFactsOfGoal } from './goals';
import { goalsContributor, goalsKeyResult, goalsPlan } from './schema';
import type { VisibleGoal } from './visibility';

export interface OwnerView {
  readonly kind: OwnerKind;
  readonly unitId: Id | null;
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  /** The unit's name, the Person's everyday name, or `null` for the Organization. */
  readonly label: string | null;
}

export interface PersonRef {
  readonly relationshipId: Id;
  readonly personId: Id | null;
  readonly name: string | null;
}

export interface KeyResultView {
  readonly id: Id;
  readonly title: string;
  readonly kind: KeyResultKind;
  readonly direction: Direction | null;
  readonly unitLabel: string | null;
  readonly currency: string | null;
  readonly startValue: string | null;
  readonly targetValue: string | null;
  readonly bound: Bound | null;
  readonly lowerValue: string | null;
  readonly upperValue: string | null;
  readonly observationCadence: ObservationCadence | null;
  readonly milestones: readonly Milestone[];
  readonly weight: string;
  readonly source: KeyResultSource;
  readonly indicatorId: Id | null;
  readonly bindingMode: KeyResultRow['bindingMode'];
  readonly sourceGoalId: Id | null;
  readonly state: KeyResultState;
  /** `null` in the colleague projection once the cycle is closing. */
  readonly measure: {
    readonly current: string | null;
    readonly attainment: number | null;
    readonly progress: number | null;
    readonly coverage: number;
    readonly pace: Pace | null;
  } | null;
  /** Absent from the colleague projection. */
  readonly reporter: PersonRef | null;
}

export interface GoalCard {
  readonly id: Id;
  readonly version: number;
  readonly view: 'full' | 'colleague';
  readonly cycle: { readonly id: Id; readonly name: string; readonly phase: CyclePhase };
  readonly owner: OwnerView;
  readonly accountable: PersonRef | null;
  readonly state: GoalState;
  readonly visibility: Visibility;
  readonly title: string;
  readonly description: string | null;
  readonly ambition: Ambition;
  readonly startsOn: LocalDate;
  readonly dueOn: LocalDate;
  /** The declared status of the last Goal Update; `not_reported` before the first. `null` in the closing colleague projection. */
  readonly status: GoalStatus | null;
  /** The goal's progress with its coverage; `null` in the closing colleague projection. A goal with no Key Result is not measured. */
  readonly progress: { readonly value: number | null; readonly coverage: number } | null;
  /** Whether it has an active Key Result: a goal with none is "not measured" and lives on its declared status. */
  readonly hasKeyResults: boolean;
  /** The date of the last Goal Update; `null` before the first, and in the colleague projection. */
  readonly lastUpdateOn: LocalDate | null;
  /** Whether the goal is Stale; `false` in the colleague projection. */
  readonly stale: boolean;
  readonly keyResults: readonly KeyResultView[];
}

export interface GoalDetail extends GoalCard {
  readonly plan: { readonly id: Id; readonly version: number; readonly state: string } | null;
  readonly baseline: Awaited<ReturnType<typeof baselineOf>>;
  readonly revisions: Awaited<ReturnType<typeof revisionsOf>>;
  readonly acknowledgement: { readonly at: string | null; readonly disagreement: string | null; readonly canAcknowledge: boolean } | null;
  readonly preset: Preset | null;
  readonly setBy: SetBy | null;
  readonly weight: string | null;
  readonly addedAfterLock: boolean;
  readonly activatedOn: LocalDate | null;
  readonly cancelledOn: LocalDate | null;
  readonly cancelReason: string | null;
  readonly contributors: readonly { readonly relationshipId: Id | null; readonly unitId: Id | null; readonly label: string | null }[];
  /** What the viewer may do; all `false` in the colleague projection. */
  readonly can: { readonly edit: boolean; readonly activate: boolean; readonly cancel: boolean; readonly reassign: boolean; readonly manageAudience: boolean };
}

type KeyResultRow = typeof goalsKeyResult.$inferSelect;

async function cyclesOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, CycleRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(goalsCycle).where(and(eq(goalsCycle.organizationId, ctx.organization.id), inArray(goalsCycle.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

async function keyResultsOf(ctx: OperationContext, goalIds: readonly Id[]): Promise<Map<Id, KeyResultRow[]>> {
  const out = new Map<Id, KeyResultRow[]>();
  if (goalIds.length === 0) return out;
  const rows = await ctx.tx.select().from(goalsKeyResult)
    .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), inArray(goalsKeyResult.goalId, [...goalIds])))
    .orderBy(asc(goalsKeyResult.position));
  for (const row of rows) out.set(row.goalId, [...(out.get(row.goalId) ?? []), row]);
  return out;
}

/** Labels of the units, Persons and relationships the cards name. */
async function labelsOf(ctx: OperationContext, input: { unitIds: readonly Id[]; relationshipIds: readonly Id[]; on: LocalDate }) {
  const units: Readonly<Record<Id, { readonly label: string | null }>> = input.unitIds.length > 0
    ? (await resolveStructure(ctx, { on: input.on, unitIds: [...new Set(input.unitIds)] })).units
    : {};
  const personOf = new Map<Id, Id>();
  for (const relationshipId of new Set(input.relationshipIds)) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (facts) personOf.set(relationshipId, facts.personId);
  }
  const names = personOf.size > 0 ? await people(ctx).displayNames(ctx, { personIds: [...new Set(personOf.values())], purpose: 'everyday' }) : new Map<Id, string>();
  return {
    unit: (id: Id) => units[id]?.label ?? null,
    person: (relationshipId: Id): PersonRef => {
      const personId = personOf.get(relationshipId) ?? null;
      return { relationshipId, personId, name: personId ? names.get(personId) ?? null : null };
    },
  };
}

function progressLine(row: KeyResultRow, goal: VisibleGoal['row']): KeyResultRow & ProgressLine {
  return {
    ...row,
    id: row.id,
    kind: row.kind,
    direction: row.direction,
    startValue: row.startValue,
    targetValue: row.targetValue,
    bound: row.bound,
    lowerValue: row.lowerValue,
    upperValue: row.upperValue,
    observationCadence: row.observationCadence,
    milestones: row.milestones,
    weight: row.weight,
    pace: row.pace,
    state: row.state,
    startsOn: goal.startsOn,
    dueOn: goal.dueOn,
  };
}

/** What the viewer may do with a goal they see in full, decided by the plans group. */
export type Abilities = GoalDetail['can'];
const NOTHING: Abilities = { edit: false, activate: false, cancel: false, reassign: false, manageAudience: false };

/** The cards of some visible goals, in their order. */
export async function goalCards(ctx: OperationContext, goals: readonly VisibleGoal[]): Promise<GoalCard[]> {
  return (await goalDetails(ctx, goals, async () => NOTHING, false)).map(({ plan: _l, baseline: _b, revisions: _v, acknowledgement: _k, preset: _p, setBy: _s, weight: _w, addedAfterLock: _a, activatedOn: _o, cancelledOn: _c, cancelReason: _r, contributors: _t, can: _n, ...card }) => card);
}

/** The shared detail of some visible goals; `abilities` says what the viewer may do with one seen in full. */
export async function goalDetails(ctx: OperationContext, goals: readonly VisibleGoal[], abilities: (goal: VisibleGoal) => Promise<Abilities>, history = true): Promise<GoalDetail[]> {
  if (goals.length === 0) return [];
  const cycles = await cyclesOf(ctx, goals.map(goal => goal.row.cycleId));
  const lines = await keyResultsOf(ctx, goals.map(goal => goal.row.id));
  const full = goals.filter(goal => goal.view === 'full').map(goal => goal.row.id);
  const contributors = full.length === 0
    ? []
    : await ctx.tx.select().from(goalsContributor).where(and(eq(goalsContributor.organizationId, ctx.organization.id), inArray(goalsContributor.goalId, full)));
  const measures = await goalMeasures(ctx, goals.map(goal => goal.row), cycles);
  const results = await latestResults(ctx, goals.filter(goal => goal.row.state === 'closed').map(goal => goal.row.id));
  const anyCycle = cycles.values().next().value as CycleRow;
  const on = cycleToday(ctx, anyCycle);
  const labels = await labelsOf(ctx, {
    on,
    unitIds: [...goals.flatMap(goal => (goal.row.ownerUnitId ? [goal.row.ownerUnitId] : [])), ...contributors.flatMap(item => (item.unitId ? [item.unitId] : []))],
    relationshipIds: [
      ...goals.flatMap(goal => [goal.row.ownerRelationshipId, goal.row.accountableRelationshipId].filter((id): id is Id => id !== null)),
      ...contributors.flatMap(item => (item.relationshipId ? [item.relationshipId] : [])),
      ...[...lines.values()].flat().flatMap(item => (item.reporterRelationshipId ? [item.reporterRelationshipId] : [])),
    ],
  });

  const out: GoalDetail[] = [];
  for (const goal of goals) {
    const row = goal.row;
    const cycle = cycles.get(row.cycleId)!;
    const phase = phaseToday(ctx, cycle);
    const colleague = goal.view === 'colleague';
    const viewer = history && !colleague ? await accessContext(ctx) : null;
    const authority = viewer && await authorityOver(ctx, ownerFactsOfGoal(row), cycleToday(ctx, cycle));
    const canSeeDisagreement = !colleague && history && (goal.readers.some(reader => reader === 'owner' || reader === 'chain' || reader === 'steward')
      || (!!row.setByRelationshipId && viewer?.relationshipIds.includes(row.setByRelationshipId)));
    const plan = authority
      ? (await ctx.tx.select({ id: goalsPlan.id, state: goalsPlan.state, version: goalsPlan.version }).from(goalsPlan).where(and(
          eq(goalsPlan.organizationId, ctx.organization.id), eq(goalsPlan.id, row.planId),
        )))[0] ?? null
      : null;
    const shown = !colleague || colleagueProjection(phase) === 'progress';
    const keyRows = (lines.get(row.id) ?? []).filter(item => !colleague || item.state === 'active');
    const measured = measures.get(row.id);
    const evidence = results.get(row.id)?.evidence;
    const { progress: live } = await evaluateGoal(ctx, row, evidence ? [] : keyRows.map(item => progressLine(item, row)), measured, cycleToday(ctx, cycle));
    const progress = evidence ? { ...evidence.progress, lines: evidence.keyResults } : live;
    const owner: OwnerView = {
      kind: row.ownerKind,
      unitId: row.ownerUnitId,
      relationshipId: row.ownerRelationshipId,
      personId: row.ownerPersonId,
      label: row.ownerUnitId ? labels.unit(row.ownerUnitId) : row.ownerRelationshipId ? labels.person(row.ownerRelationshipId).name : null,
    };
    const keyResults: KeyResultView[] = keyRows.map((item) => {
      const measure = progress.lines.find(line => line.id === item.id);
      return {
        id: item.id,
        title: item.title,
        kind: item.kind,
        direction: item.direction,
        unitLabel: item.unitLabel,
        currency: item.currency,
        startValue: item.startValue,
        targetValue: item.targetValue,
        bound: item.bound,
        lowerValue: item.lowerValue,
        upperValue: item.upperValue,
        observationCadence: item.observationCadence,
        milestones: item.milestones,
        weight: item.weight,
        source: item.source,
        indicatorId: item.indicatorId,
        bindingMode: item.bindingMode,
        sourceGoalId: !colleague ? item.sourceGoalId : null,
        state: item.state,
        measure: shown && measure ? { current: measure.current, attainment: measure.attainment, progress: measure.progress, coverage: measure.coverage, pace: measure.pace } : null,
        reporter: !colleague && item.reporterRelationshipId ? labels.person(item.reporterRelationshipId) : null,
      };
    });
    out.push({
      id: row.id,
      version: row.version,
      view: goal.view,
      cycle: { id: cycle.id, name: cycle.name, phase },
      owner,
      accountable: row.accountableRelationshipId ? labels.person(row.accountableRelationshipId) : null,
      state: row.state,
      visibility: row.visibility,
      title: row.title,
      description: row.description,
      ambition: row.ambition,
      startsOn: row.startsOn,
      dueOn: row.dueOn,
      status: shown ? measured?.status ?? 'not_reported' : null,
      progress: shown ? { value: progress.value, coverage: progress.coverage } : null,
      hasKeyResults: keyRows.some(item => item.state === 'active'),
      lastUpdateOn: colleague ? null : measured?.lastUpdateOn ?? null,
      stale: colleague ? false : measured?.stale ?? false,
      keyResults,
      preset: colleague ? null : row.preset,
      setBy: colleague ? null : row.setBy,
      weight: colleague ? null : row.weight,
      addedAfterLock: row.addedAfterLock,
      activatedOn: row.activatedOn,
      cancelledOn: row.cancelledOn,
      cancelReason: colleague ? null : row.cancelReason,
      plan,
      baseline: history && !colleague ? await baselineOf(ctx, row, cycle) : null,
      revisions: history && !colleague ? await revisionsOf(ctx, row.id) : [],
      acknowledgement: canSeeDisagreement && row.setBy === 'manager'
        ? {
            at: row.acknowledgedAt ?? null,
            disagreement: row.disagreementNote,
            canAcknowledge: authority === 'owner' && row.state === 'active' && !row.acknowledgedAt && cycle.state === 'open',
          }
        : null,
      contributors: colleague
        ? []
        : contributors.filter(item => item.goalId === row.id && (item.validTo === null || item.validTo > on)).map(item => ({
            relationshipId: item.relationshipId,
            unitId: item.unitId,
            label: item.unitId ? labels.unit(item.unitId) : item.relationshipId ? labels.person(item.relationshipId).name : null,
          })),
      can: colleague ? NOTHING : await abilities(goal),
    });
  }
  return out;
}
