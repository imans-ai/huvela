import { and, eq, inArray, ne } from 'drizzle-orm';
import { unitDescendants } from '../../org';
import { scopesOf } from '../../../kernel/access';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, refuse, requirePermission } from '../cycles/kinds';
import { hasPerformanceTrait } from '../cycles/scope';
import { readGoalSettings } from '../cycles/settings';
import { goalsGoal } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { goalMeasures } from '../updates/measures';
import { type ProgrammeMember, programmeCell } from './domain/statistics';

export const programmeStats = defineQuery('goals.programmeStats', async (ctx, input: { cycleId: Id; unitId?: Id }) => {
  requirePermission(ctx, GOALS_MANAGE);
  const cycle = await requireCycle(ctx, input.cycleId);
  const { scopes } = await scopesOf(ctx, { capability: GOALS_MANAGE });
  const cohortScope = input.unitId ?? cycle.scopeUnitId;
  const applicable = scopes.filter(scope => scope.legalEntityIds === null || (cycle.scopeLegalEntityId !== null && scope.legalEntityIds.includes(cycle.scopeLegalEntityId)));
  const covers = (unitId: Id | null) => applicable.some(scope => scope.unitIds === null || (unitId !== null && scope.unitIds.includes(unitId)));
  if (!covers(cohortScope)) throw refuse('no_access', 'programme_outside_scope');
  const on = LocalDate.min(cycle.endsOn, LocalDate.max(cycle.startsOn, cycleToday(ctx, cycle)));
  const units = cycle.scopeUnitId ? new Set(await unitDescendants(ctx, { unitIds: [cycle.scopeUnitId], on })) : null;
  const members = new Map<Id, ProgrammeMember>();
  for (const fact of await people(ctx).relationshipFacts(ctx, { on, predicates: [] })) {
    if (cycle.scopeLegalEntityId && fact.legalEntityId !== cycle.scopeLegalEntityId) continue;
    const placements = (await people(ctx).unitsOf(ctx, { relationshipId: fact.relationshipId, on })).filter(unitId => !units || units.has(unitId));
    if (units && !placements.length) continue;
    // The first current placement is the home unit: never count a relationship twice.
    const unitId = placements[0] ?? null;
    if (await hasPerformanceTrait(ctx, fact.relationshipId, on)) members.set(fact.relationshipId, { unitId, hasPlan: false, due: 0, updated: 0, stale: 0 });
  }
  const population = [...members.values()];
  const { minimumGroupSize } = await readGoalSettings(ctx);
  const preview = programmeCell(population, input.unitId, minimumGroupSize);
  if (preview.state === 'suppressed') return preview;
  const cohort = [...members].filter(([, member]) => !input.unitId || member.unitId === input.unitId).map(([id]) => id);
  const candidates = await ctx.tx.select({ id: goalsGoal.id }).from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id),
    eq(goalsGoal.cycleId, cycle.id), ne(goalsGoal.state, 'cancelled'), inArray(goalsGoal.ownerRelationshipId, cohort)));
  const rows = (await visibleGoals(ctx, { kind: 'goals', goalIds: candidates.map(({ id }) => id) })).filter(({ view }) => view === 'full').map(({ row }) => row);
  const measured = await goalMeasures(ctx, rows, new Map([[cycle.id, cycle]]));
  for (const row of rows) {
    const member = row.ownerRelationshipId ? members.get(row.ownerRelationshipId) : undefined;
    if (!member) continue;
    member.hasPlan = true;
    const metric = measured.get(row.id);
    if (metric?.stale) member.stale += 1;
    if (!metric?.slot) continue;
    member.due += 1;
    if (!metric.owed) member.updated += 1;
  }
  return programmeCell(population, input.unitId, minimumGroupSize);
});
