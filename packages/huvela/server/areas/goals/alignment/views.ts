import { and, eq, inArray, ne } from 'drizzle-orm';
import { getUnit, unitDescendants, unitTree } from '../../org';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_USE, notFound, requirePermission } from '../cycles/kinds';
import { hasPerformanceTrait } from '../cycles/scope';
import { goalsGoal } from '../plans/schema';
import { goalCards } from '../plans/views';
import { visibleGoals } from '../plans/visibility';
import { measure } from '../updates/measures';
import { adoption } from './domain/graph';
import { activeLinks } from './links';
import type { goalsLink } from './schema';

import { readGoalSettings } from '../cycles/settings';

type Link = typeof goalsLink.$inferSelect;
const projectLink = ({ id, sourceGoalId, targetGoalId, targetKeyResultId, kind, primary }: Link) => ({ id, sourceGoalId, targetGoalId, targetKeyResultId, kind, primary });

async function cards(ctx: OperationContext, visible: Awaited<ReturnType<typeof visibleGoals>>) {
  return (await goalCards(ctx, visible)).map(({ id, title, status, state, progress, owner, version }) => ({ id, title, status, state, progress, unitId: owner.unitId, version }));
}

export const tree = defineQuery('goals.tree', async (ctx, input: { goalId?: Id; cycleId?: Id }) => {
  requirePermission(ctx, GOALS_USE);
  if (!input.goalId && !input.cycleId) return { nodes: [], unaligned: [], links: [] };
  if (input.cycleId) await requireCycle(ctx, input.cycleId);
  const links = await activeLinks(ctx);
  const primary = links.filter(row => row.primary);
  const endpointIds = primary.flatMap(row => [row.sourceGoalId, row.targetGoalId]);
  const base = input.goalId ? [input.goalId] : [];
  const visible = await visibleGoals(ctx, { kind: 'goals', goalIds: [...new Set([...base, ...endpointIds])] });
  const inCycle = input.cycleId ? await visibleGoals(ctx, { kind: 'collective', cycleId: input.cycleId }) : [];
  const allowed = new Map([...visible, ...inCycle].map(item => [item.row.id, item]));
  if (input.goalId && !allowed.has(input.goalId)) throw notFound('goal');
  const missing = [...new Set(endpointIds.filter(id => !allowed.has(id)))];
  const hidden = missing.length ? await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), ne(goalsGoal.visibility, 'confidential'), inArray(goalsGoal.id, missing))) : [];
  const restricted = new Set(hidden.map(({ id }) => id));
  const bySource = new Map(primary.filter(row => allowed.has(row.targetGoalId) || restricted.has(row.targetGoalId)).map(row => [row.sourceGoalId, row]));
  const included = new Set<Id>();
  const rows: { id: Id; depth: number }[] = [];
  function visit(id: Id, depth: number) {
    if (included.has(id) || !allowed.has(id)) return;
    included.add(id);
    rows.push({ id, depth });
    for (const row of primary) if (row.targetGoalId === id) visit(row.sourceGoalId, depth + 1);
  }
  const roots = input.goalId ? [input.goalId] : inCycle.filter(({ row }) => row.ownerKind === 'organization' || bySource.has(row.id)).map(({ row }) => row.id);
  for (const id of roots) {
    let root = id;
    const visited = new Set<Id>();
    for (let next = bySource.get(root); next && allowed.has(next.targetGoalId) && !visited.has(next.targetGoalId); next = bySource.get(root)) {
      visited.add(root);
      root = next.targetGoalId;
    }
    visit(root, 0);
  }
  const unaligned = inCycle.filter(({ row }) => allowed.has(row.id) && !included.has(row.id) && !bySource.has(row.id));
  const projected = new Map((await cards(ctx, [...included].flatMap(id => allowed.get(id) ?? []))).map(item => [item.id, item]));
  const nodes = rows.flatMap(({ id, depth }) => {
    const card = projected.get(id);
    const parent = bySource.get(id);
    return card ? [{ ...card, depth, restrictedParent: parent ? restricted.has(parent.targetGoalId) : false, restrictedContributions: primary.filter(row => row.targetGoalId === id && restricted.has(row.sourceGoalId)).length }] : [];
  });
  return { nodes, unaligned: await cards(ctx, unaligned), links: links.filter(row => included.has(row.sourceGoalId) && included.has(row.targetGoalId)).map(projectLink) };
});

export const map = defineQuery('goals.map', async (ctx, input: { cycleId?: Id }) => {
  requirePermission(ctx, GOALS_USE);
  if (!input.cycleId) return { on: null, organization: [], units: [], links: [] };
  const cycle = await requireCycle(ctx, input.cycleId);
  const on = LocalDate.min(cycle.endsOn, LocalDate.max(cycle.startsOn, cycleToday(ctx, cycle)));
  const structure = await unitTree(ctx, { on, legalEntityId: cycle.scopeLegalEntityId });
  const scope = cycle.scopeUnitId ? new Set(await unitDescendants(ctx, { unitIds: [cycle.scopeUnitId], on })) : null;
  const visible = await visibleGoals(ctx, { kind: 'collective', cycleId: cycle.id });
  const collective = await cards(ctx, visible);
  const owners = new Map<Id, Set<Id>>();
  for (const fact of await people(ctx).relationshipFacts(ctx, { on, predicates: [] })) {
    if (cycle.scopeLegalEntityId && fact.legalEntityId !== cycle.scopeLegalEntityId) continue;
    if (!await hasPerformanceTrait(ctx, fact.relationshipId, on)) continue;
    for (const unitId of await people(ctx).unitsOf(ctx, { relationshipId: fact.relationshipId, on })) {
      if (scope && !scope.has(unitId)) continue;
      const ids = owners.get(unitId) ?? new Set<Id>();
      ids.add(fact.relationshipId);
      owners.set(unitId, ids);
    }
  }
  const { minimumGroupSize } = await readGoalSettings(ctx);
  const eligible = [...new Set([...owners.values()].filter(ids => ids.size >= minimumGroupSize).flatMap(ids => [...ids]))];
  const candidates = eligible.length ? await ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.cycleId, cycle.id), ne(goalsGoal.state, 'cancelled'), inArray(goalsGoal.ownerRelationshipId, eligible))) : [];
  const confidential = new Set((await visibleGoals(ctx, { kind: 'goals', goalIds: candidates.filter(({ visibility }) => visibility === 'confidential').map(({ id }) => id) })).map(({ row }) => row.id));
  const personal = candidates.filter(({ id, visibility }) => visibility !== 'confidential' || confidential.has(id));
  const { measures } = await measure(ctx, personal);
  const units = structure.units.filter(unit => !scope || scope.has(unit.id)).map(({ id, name, closedOn }) => ({ id, name, closed: closedOn !== null && closedOn <= cycleToday(ctx, cycle) }));
  for (const id of new Set(collective.flatMap(({ unitId }) => unitId && !units.some(row => row.id === unitId) ? [unitId] : []))) {
    const detail = await getUnit(ctx, { id, on });
    const before = detail.closedOn && await getUnit(ctx, { id, on: LocalDate.addDays(detail.closedOn, -1) });
    if (before && before.node) units.push({ id, name: before.node.name, closed: true });
  }
  const ids = new Set(collective.map(({ id }) => id));
  return {
    on,
    organization: collective.filter(({ unitId }) => !unitId),
    units: units.map((unit) => {
      const population = owners.get(unit.id) ?? new Set<Id>();
      const rows = personal.filter(({ ownerRelationshipId }) => ownerRelationshipId && population.has(ownerRelationshipId));
      return { ...unit, goals: collective.filter(({ unitId }) => unitId === unit.id), adoption: adoption(population.size, new Set(rows.map(row => row.ownerRelationshipId)).size, new Set(rows.filter(row => measures.get(row.id)?.stale).map(row => row.ownerRelationshipId)).size, minimumGroupSize) };
    }),
    links: (await activeLinks(ctx)).filter(row => ids.has(row.sourceGoalId) && ids.has(row.targetGoalId)).map(projectLink),
  };
});
