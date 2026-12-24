/**
 * Who may own goals in a cycle: the scope decides it, as of a date, through the people and org
 * Timelines; it never ejects an existing plan. A goal owned by a relationship also needs the
 * relationship's `performance` trait on the goal's dates, so that no individual goal is given to a
 * contractor or an external worker (ADR 0114).
 */
import { traitsMany } from '../../people';
import { getUnit, unitDescendants } from '../../org';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { refuse } from './kinds';
import type { CycleRow } from './cycles';

/** The owner of a goal or a plan: the Organization, an Organisational Unit or an Employment Relationship. */
export type GoalOwner
  = | { readonly kind: 'organization' }
    | { readonly kind: 'org_unit'; readonly unitId: Id }
    | { readonly kind: 'relationship'; readonly relationshipId: Id };

/**
 * Whether a relationship carries the `performance` trait on a date. The people area answers it from
 * the relationship's kind and Worker Category; a relationship it holds no row for (one known only
 * to the people port, as in the harness) is judged by its kind's default, which only `employee`
 * and `intern` carry (ADR 0014 item 4).
 */
export async function hasPerformanceTrait(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<boolean> {
  const found = (await traitsMany(ctx, { relationshipIds: [relationshipId], date: on })).get(relationshipId);
  if (found) return found.performance;
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [relationshipId] });
  return facts?.kind === 'employee' || facts?.kind === 'intern';
}

/** The units under a cycle's scope unit on a date, itself included. */
async function scopeUnits(ctx: OperationContext, cycle: CycleRow, on: LocalDate): Promise<readonly Id[]> {
  return cycle.scopeUnitId ? unitDescendants(ctx, { unitIds: [cycle.scopeUnitId], on }) : [];
}

/**
 * Refuses an owner the cycle's scope does not cover on `on`: an Organization goal only in a cycle of
 * the Organization; a unit goal for the scope unit or a unit under it, or, for a Legal Entity's
 * cycle, a unit open to that Legal Entity; a relationship in force on the date, placed under the
 * scope unit or employed by the scope's Legal Entity.
 */
export async function checkOwnerInScope(ctx: OperationContext, cycle: CycleRow, owner: GoalOwner, on: LocalDate): Promise<void> {
  if (owner.kind === 'organization') {
    if (cycle.scopeKind !== 'organization') throw refuse('invalid_input', 'owner_outside_scope', ['owner']);
    return;
  }
  if (owner.kind === 'org_unit') {
    const unit = await getUnit(ctx, { id: owner.unitId, on }).catch(() => null);
    if (!unit) throw refuse('invalid_input', 'unknown_unit', ['owner', 'unitId']);
    if (!unit.node) throw refuse('invalid_input', 'unit_not_open', ['owner', 'unitId']);
    if (cycle.scopeKind === 'org_unit' && !(await scopeUnits(ctx, cycle, on)).includes(owner.unitId)) throw refuse('invalid_input', 'owner_outside_scope', ['owner']);
    if (cycle.scopeKind === 'legal_entity' && unit.node.legalEntityId !== null && unit.node.legalEntityId !== cycle.scopeLegalEntityId) {
      throw refuse('invalid_input', 'owner_outside_scope', ['owner']);
    }
    return;
  }
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [owner.relationshipId] });
  if (!facts) throw refuse('invalid_input', 'relationship_not_in_force', ['owner', 'relationshipId']);
  if (cycle.scopeKind === 'legal_entity' && facts.legalEntityId !== cycle.scopeLegalEntityId) throw refuse('invalid_input', 'owner_outside_scope', ['owner']);
  if (cycle.scopeKind === 'org_unit') {
    const units = await people(ctx).unitsOf(ctx, { relationshipId: owner.relationshipId, on });
    const under = await scopeUnits(ctx, cycle, on);
    if (!units.some(unitId => under.includes(unitId))) throw refuse('invalid_input', 'owner_outside_scope', ['owner']);
  }
}
