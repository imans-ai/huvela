import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { unitDescendants } from '../../org';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { reaches } from '../alignment/domain/graph';
import { refuse } from '../cycles/kinds';
import { findIndicator } from '../indicators/indicators';
import type { Definition } from './domain/definition';
import { goalsGoal, goalsKeyResult } from './schema';
import { visibleGoals } from './visibility';

type Goal = Pick<typeof goalsGoal.$inferSelect, 'id' | 'ownerKind' | 'ownerUnitId' | 'visibility' | 'state'>;

export async function lockSourceGraph(ctx: CommandContext) {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`goals.source:${ctx.organization.id}`}, 0))`);
}

export function sourceRefusal(source: Goal, parent: Goal, descendant: boolean) {
  if (source.ownerKind === 'relationship') return 'goal_source_person';
  if (source.visibility === 'organization') return null;
  if (source.visibility === 'restricted' && parent.visibility === 'restricted' && descendant) return null;
  return 'goal_source_audience';
}

export async function contained(ctx: OperationContext, source: Goal, parent: Goal, on: LocalDate) {
  const descendant = source.visibility === 'restricted' && parent.visibility === 'restricted' && source.ownerUnitId && parent.ownerUnitId
    ? (await unitDescendants(ctx, { unitIds: [source.ownerUnitId], on })).includes(parent.ownerUnitId)
    : false;
  return sourceRefusal(source, parent, descendant);
}

async function dependencies(ctx: OperationContext) {
  return ctx.tx.select({ from: goalsKeyResult.goalId, to: goalsKeyResult.sourceGoalId }).from(goalsKeyResult).where(and(
    eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.state, 'active'), isNotNull(goalsKeyResult.sourceGoalId),
  ));
}

export async function validateSources(ctx: OperationContext, parent: Goal, definition: Definition, on: LocalDate) {
  for (const [index, line] of definition.keyResults.entries()) {
    const field = ['definition', 'keyResults', index];
    if (line.indicatorId) {
      const indicator = Id.is(line.indicatorId) ? await findIndicator(ctx, line.indicatorId) : null;
      if (!indicator || indicator.kind !== line.kind || indicator.currency !== line.currency || (line.kind === 'number' && indicator.unitLabel !== line.unitLabel)) {
        throw refuse('invalid_input', 'indicator_measure_mismatch', [...field, 'indicatorId']);
      }
    }
    if (!line.sourceGoalId) continue;
    const id = line.sourceGoalId;
    if (id === parent.id) throw refuse('invalid_input', 'goal_source_cycle', [...field, 'sourceGoalId']);
    const [visible] = Id.is(id) ? await visibleGoals(ctx, { kind: 'goal', goalId: id }) : [];
    if (!visible) throw refuse('invalid_input', 'unknown_goal_source', [...field, 'sourceGoalId']);
    const rule = await contained(ctx, visible.row, parent, on);
    if (rule) throw refuse('invalid_input', rule, [...field, 'sourceGoalId']);
    if (reaches(await dependencies(ctx), id, parent.id)) throw refuse('invalid_input', 'goal_source_cycle', [...field, 'sourceGoalId']);
  }
}

export async function validateAudienceChange(ctx: OperationContext, proposed: Goal, on: LocalDate) {
  for (const edge of await dependencies(ctx)) {
    if (!edge.to || (edge.from !== proposed.id && edge.to !== proposed.id)) continue;
    const otherId = edge.from === proposed.id ? edge.to : edge.from;
    const [other] = await ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.id, otherId)));
    if (!other || other.state === 'cancelled') continue;
    const rule = edge.from === proposed.id ? await contained(ctx, other, proposed, on) : await contained(ctx, proposed, other, on);
    if (rule) throw refuse('domain_rule_violated', rule, ['visibility']);
  }
}
