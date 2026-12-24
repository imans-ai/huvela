import { and, desc, eq, inArray, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { unitDescendants } from '../../org';
import { accessContext, scopesOf } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { activeLinks } from '../alignment/links';
import { type CycleRow, cycleToday, phaseToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_USE, goalCycleKind, refuse, requirePermission } from '../cycles/kinds';
import { checkOwnerInScope } from '../cycles/scope';
import { authorityOver } from '../plans/authority';
import { revisionsOf } from '../plans/definitions';
import { initiativeInput, writeInitiative } from '../plans/follow-up';
import { findGoal, ownerFactsOfGoal } from '../plans/goals';
import { goalsGoal } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { goalMeasures } from '../updates/measures';
import { agendaReasons } from './domain/agenda';
import { goalsRitual, goalsRitualAgendaEntry, goalsRitualDecision, goalsRitualParticipant, ritualKinds } from './schema';

type Scope = { kind: 'cycle' } | { kind: 'org_unit'; unitId: Id };
const scopeOf = (unitId: Id | null): Scope => unitId ? { kind: 'org_unit', unitId } : { kind: 'cycle' };
export const holdRitualInput = z.object({
  kind: z.enum(ritualKinds), cycleId: Id.schema, heldOn: LocalDate.schema,
  scope: z.discriminatedUnion('kind', [z.object({ kind: z.literal('cycle') }), z.object({ kind: z.literal('org_unit'), unitId: Id.schema })]),
  facilitatorRelationshipId: Id.schema, participants: z.array(Id.schema).min(1).max(100),
  notes: z.string().trim().max(4000).nullish(),
  decisions: z.array(z.object({ goalId: Id.schema.nullish(), text: z.string().trim().min(1).max(2000), initiative: initiativeInput.optional() })).max(50),
});

async function stewardOf(ctx: OperationContext, cycle: CycleRow, unitId: Id | null) {
  if (!ctx.can(GOALS_MANAGE)) return false;
  const { scopes } = await scopesOf(ctx, { capability: GOALS_MANAGE });
  const unit = unitId ?? cycle.scopeUnitId;
  return scopes.some(scope =>
    (scope.unitIds === null || (unit !== null && scope.unitIds.includes(unit)))
    && (scope.legalEntityIds === null || (cycle.scopeLegalEntityId !== null && scope.legalEntityIds.includes(cycle.scopeLegalEntityId))));
}

export async function writeRitual(ctx: CommandContext, input: z.output<typeof holdRitualInput>, demo?: { id: Id }) {
  requirePermission(ctx, GOALS_USE);
  const org = ctx.organization.id;
  const setup = holdRitualInput.safeParse(input);
  if (!setup.success) throw refuse('invalid_input', 'invalid_ritual');
  const { kind, cycleId, heldOn, facilitatorRelationshipId, notes, decisions } = setup.data;
  const unitId = input.scope.kind === 'org_unit' ? input.scope.unitId : null;
  const cycle = await requireCycle(ctx, cycleId, { lock: true });
  if (heldOn < cycle.startsOn || heldOn > cycle.endsOn || heldOn > cycleToday(ctx, cycle)) throw refuse('invalid_input', 'ritual_date_outside_cycle', ['heldOn']);
  if (unitId) await checkOwnerInScope(ctx, cycle, { kind: 'org_unit', unitId }, heldOn);
  const unitScope = unitId ?? cycle.scopeUnitId;
  const units = unitScope ? new Set(await unitDescendants(ctx, { unitIds: [unitScope], on: heldOn })) : null;
  const participants = [...new Set(input.participants)].filter(id => id !== facilitatorRelationshipId);
  if (!participants.length) throw refuse('invalid_input', 'ritual_requires_group', ['participants']);
  const viewer = await accessContext(ctx);
  if (!demo && !viewer.relationshipIds.includes(facilitatorRelationshipId) && !await stewardOf(ctx, cycle, unitId)) throw refuse('no_access', 'ritual_facilitator_only');
  for (const relationshipId of [facilitatorRelationshipId, ...participants]) {
    await checkOwnerInScope(ctx, cycle, { kind: 'relationship', relationshipId }, heldOn);
    if (units && !(await people(ctx).unitsOf(ctx, { relationshipId, on: heldOn })).some(id => units.has(id))) {
      throw refuse('invalid_input', 'ritual_participant_outside_scope', ['participants']);
    }
  }
  const [previous] = await ctx.tx.select({ heldOn: goalsRitual.heldOn }).from(goalsRitual).where(and(
    eq(goalsRitual.organizationId, org), eq(goalsRitual.cycleId, cycleId), unitId ? eq(goalsRitual.unitId, unitId) : isNull(goalsRitual.unitId), lte(goalsRitual.heldOn, heldOn),
  )).orderBy(desc(goalsRitual.heldOn)).limit(1);
  const candidates = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, org), eq(goalsGoal.cycleId, cycleId)));
  const visible = await visibleGoals(ctx, { kind: 'goals', goalIds: candidates.map(({ id }) => id) });
  const goals = new Map<Id, typeof visible[number]>();
  for (const item of visible) {
    const { ownerUnitId, ownerRelationshipId } = item.row;
    if (!units || (ownerUnitId && units.has(ownerUnitId)) || (ownerRelationshipId && (await people(ctx).unitsOf(ctx, { relationshipId: ownerRelationshipId, on: heldOn })).some(id => units.has(id)))) goals.set(item.row.id, item);
  }
  const active = [...goals.values()].filter(({ row }) => row.state === 'active' && row.startsOn <= heldOn && (!row.activatedOn || row.activatedOn <= heldOn));
  const links = (await activeLinks(ctx)).filter(link => link.kind === 'depends_on' && goals.has(link.sourceGoalId));
  const targets = await visibleGoals(ctx, { kind: 'goals', goalIds: [...new Set(links.map(link => link.targetGoalId))] });
  const measures = await goalMeasures(ctx, active.map(({ row }) => row), new Map([[cycle.id, cycle]]), heldOn);
  const targetCycles = new Map([[cycle.id, cycle]]);
  for (const { row } of targets) if (!targetCycles.has(row.cycleId)) targetCycles.set(row.cycleId, await requireCycle(ctx, row.cycleId));
  const targetMeasures = await goalMeasures(ctx, targets.map(({ row }) => row), targetCycles, heldOn);
  const [meeting] = await ctx.tx.insert(goalsRitual).values({ id: demo?.id, organizationId: org, cycleId, unitId, heldOn, kind, facilitatorRelationshipId, notes: notes || null }).returning();
  const ritualId = meeting!.id;
  const changes: AuditChange[] = [{ table: goalsRitual, id: ritualId, fields: [goalsRitual.kind, goalsRitual.heldOn, goalsRitual.cycleId, goalsRitual.unitId, goalsRitual.facilitatorRelationshipId, goalsRitual.notes] }];
  const attendees = await ctx.tx.insert(goalsRitualParticipant).values(participants.map(relationshipId => ({ organizationId: org, ritualId, relationshipId }))).returning();
  for (const attendee of attendees) changes.push({ table: goalsRitualParticipant, id: attendee.id, fields: [goalsRitualParticipant.relationshipId] });
  for (const { row, view } of active) {
    const metrics = measures.get(row.id);
    const revised = view === 'full' && previous && (await revisionsOf(ctx, row.id)).some(({ effectiveOn }) => effectiveOn > previous.heldOn && effectiveOn <= heldOn);
    const dependencyGoalIds = links.filter(link => link.sourceGoalId === row.id && ['at_risk', 'off_track'].includes(targetMeasures.get(link.targetGoalId)?.status ?? '')).map(link => link.targetGoalId);
    const reasons = agendaReasons({ heldOn, dueOn: row.dueOn, status: metrics?.status, stale: view === 'full' && metrics?.stale, revised, dependency: dependencyGoalIds.length > 0 });
    if (!reasons.length) continue;
    const [entry] = await ctx.tx.insert(goalsRitualAgendaEntry).values({ organizationId: org, ritualId, goalId: row.id, reasons, dependencyGoalIds }).returning();
    changes.push({ table: goalsRitualAgendaEntry, id: entry!.id, fields: [goalsRitualAgendaEntry.goalId, goalsRitualAgendaEntry.reasons, goalsRitualAgendaEntry.dependencyGoalIds] });
  }
  for (const [position, decision] of decisions.entries()) {
    if (decision.goalId && goals.get(decision.goalId)?.view !== 'full') throw refuse('invalid_input', 'ritual_decision_goal_unavailable', ['decisions', position]);
    if (decision.initiative && !decision.goalId) throw refuse('invalid_input', 'initiative_needs_goal', ['decisions', position]);
    const [saved] = await ctx.tx.insert(goalsRitualDecision).values({ organizationId: org, ritualId, goalId: decision.goalId ?? null, text: decision.text, position }).returning();
    changes.push({ table: goalsRitualDecision, id: saved!.id, fields: [goalsRitualDecision.goalId, goalsRitualDecision.text] });
    if (decision.initiative && decision.goalId) {
      const row = await findGoal(ctx, decision.goalId, { lock: true });
      if (!row || !(await visibleGoals(ctx, { kind: 'goal', goalId: row.id })).some(({ view }) => view === 'full')) throw refuse('invalid_input', 'ritual_decision_goal_unavailable', ['decisions', position]);
      if (!demo && !await authorityOver(ctx, ownerFactsOfGoal(row), cycleToday(ctx, cycle))) throw refuse('no_access', 'not_your_goal', ['decisions', position]);
      await writeInitiative(ctx, row, decision.initiative, saved!.id);
    }
  }
  await recordAuditEvent(ctx, { action: 'goals.ritual.held', subject: { kind: goalCycleKind, id: cycleId }, changes });
  return { id: ritualId };
}

export const holdRitual = defineCommand('goals.holdRitual', (ctx, input: z.output<typeof holdRitualInput>) => writeRitual(ctx, input));

export const rituals = defineQuery('goals.rituals', async (ctx, input: { id?: Id; cycleId?: Id }) => {
  requirePermission(ctx, GOALS_USE);
  const org = ctx.organization.id;
  const viewer = await accessContext(ctx);
  const meetings = await ctx.tx.select().from(goalsRitual).where(and(eq(goalsRitual.organizationId, org), input.id ? eq(goalsRitual.id, input.id) : undefined,
    input.cycleId ? eq(goalsRitual.cycleId, input.cycleId) : undefined)).orderBy(desc(goalsRitual.heldOn), goalsRitual.id);
  const result = [];
  for (const { id, cycleId, unitId, heldOn, facilitatorRelationshipId, kind, notes } of meetings) {
    const participants = (await ctx.tx.select({ relationshipId: goalsRitualParticipant.relationshipId }).from(goalsRitualParticipant).where(and(eq(goalsRitualParticipant.organizationId, org), eq(goalsRitualParticipant.ritualId, id))).orderBy(goalsRitualParticipant.relationshipId)).map(({ relationshipId }) => relationshipId);
    const cycle = await requireCycle(ctx, cycleId);
    if (![facilitatorRelationshipId, ...participants].some(member => viewer.relationshipIds.includes(member)) && !await stewardOf(ctx, cycle, unitId)) continue;
    const entries = await ctx.tx.select().from(goalsRitualAgendaEntry).where(and(eq(goalsRitualAgendaEntry.organizationId, org), eq(goalsRitualAgendaEntry.ritualId, id))).orderBy(goalsRitualAgendaEntry.goalId);
    const decisions = await ctx.tx.select().from(goalsRitualDecision).where(and(eq(goalsRitualDecision.organizationId, org), eq(goalsRitualDecision.ritualId, id))).orderBy(goalsRitualDecision.position);
    const ids = [...new Set([...entries.flatMap(entry => [entry.goalId, ...entry.dependencyGoalIds]), ...decisions.flatMap(({ goalId }) => goalId ? [goalId] : [])])];
    const visible = new Map((await visibleGoals(ctx, { kind: 'goals', goalIds: ids })).map(goal => [goal.row.id, goal]));
    const hidden = entries.filter(entry => !visible.has(entry.goalId)).map(({ goalId }) => goalId);
    const restricted = hidden.length ? await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, org), inArray(goalsGoal.id, hidden), eq(goalsGoal.visibility, 'restricted'), eq(goalsGoal.ownerKind, 'relationship'))) : [];
    const agenda = entries.flatMap(({ goalId, reasons, dependencyGoalIds }) => {
      const item = visible.get(goalId);
      if (!item) return [];
      const phase = phaseToday(ctx, cycle);
      const allowedReasons = reasons.filter((reason) => {
        if (item.view === 'colleague' && (reason === 'stale' || reason === 'revised' || phase === 'closing' || phase === 'closed')) return reason === 'closing_soon';
        return reason !== 'dependency' || dependencyGoalIds.some(target => visible.get(target)?.view === 'full');
      });
      return allowedReasons.length ? [{ goalId, title: item.row.title, reasons: allowedReasons }] : [];
    });
    const scope = scopeOf(unitId);
    result.push({ id, cycleId, heldOn, facilitatorRelationshipId, kind, notes, scope, participants, agenda, restrictedAgendaCount: restricted.length,
      decisions: decisions.filter(({ goalId }) => !goalId || visible.get(goalId)?.view === 'full').map(({ id, goalId, text }) => ({ id, goalId, text })),
      next: { cycleId, kind, scope, facilitatorRelationshipId, participants },
    });
  }
  return result;
});
