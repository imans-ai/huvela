/**
 * Who may act on a requisition (ADR 0174):
 *
 * - A specialist holding a capability through a Grant acts on the requisitions whose Legal Entity
 *   and unit lie inside one of their Grants for it (`scopesOf`, the access kernel's read of Grant
 *   scopes for records that are not about a Person).
 * - A manager asks for a hire (`huvela.recruiting.requisitions_request`) for the units they head,
 *   with every unit under them, and the units their reports work in, as of today. Who heads a unit
 *   and who reports to whom come from the people port; the units under a unit from `org`.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type GrantScopes, accessContext, scopesOf } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { UNKNOWN, people } from '../../../kernel/people-port';
import { orgChoices } from '../../org';
import { recruitingToday } from '../configuration/kinds';

/** How deep the reporting line is followed for "the units one manages people in". */
const REPORT_DEPTH = 20;

export interface Place {
  readonly legalEntityId: Id;
  readonly unitId: Id | null;
}

/** The actor's Grant scopes for a capability, or `null` without its Host Permission. */
export async function grantScopes(ctx: OperationContext, capability: PermissionCode): Promise<GrantScopes | null> {
  if (!ctx.can(capability)) return null;
  return scopesOf(ctx, { capability });
}

/** Whether one Grant's scope holds the place (its Legal Entity, and its unit when the Grant names units). */
export function covers(scopes: GrantScopes | null, place: Place): boolean {
  if (!scopes) return false;
  return scopes.scopes.some(scope => (scope.legalEntityIds === null || scope.legalEntityIds.includes(place.legalEntityId))
    && (scope.unitIds === null || (place.unitId !== null && scope.unitIds.includes(place.unitId))));
}

/** The units the actor heads (with the units under them) or manages people in, today; empty for an actor linked to nobody. */
export async function managedUnits(ctx: OperationContext): Promise<ReadonlySet<Id>> {
  const context = await accessContext(ctx);
  const mine = new Set(context.relationshipIds);
  const units = new Set<Id>();
  if (context.personId === null || mine.size === 0) return units;
  const on = recruitingToday(ctx);
  const port = people(ctx);
  const reports = new Set<Id>();
  for (const relationshipId of mine) {
    for (const report of await port.reports(ctx, { managerRelationshipId: relationshipId, on, depth: REPORT_DEPTH })) reports.add(report);
  }
  if (reports.size > 0) {
    for (const facts of await port.relationshipFacts(ctx, { on, relationshipIds: [...reports] })) {
      if (facts.unitId !== UNKNOWN) units.add(facts.unitId);
    }
  }
  const tree = (await orgChoices(ctx, { on })).units;
  const headed: Id[] = [];
  for (const unit of tree) {
    const head = await port.unitHead(ctx, { unitId: unit.id, on });
    if (head !== null && mine.has(head)) headed.push(unit.id);
  }
  const under = new Set(headed);
  // The tree is depth first: a unit's descendants follow it, so one pass adds every unit under a headed one.
  for (const unit of tree) {
    if (unit.parentId !== null && under.has(unit.parentId)) under.add(unit.id);
  }
  for (const unit of under) units.add(unit);
  return units;
}
