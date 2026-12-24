/**
 * Who reaches which plan (ADR 0172). Every read and every command of the module goes through here;
 * nothing else decides it.
 *
 * - **Visible**: the plan's Origin Kind answers for the row (its `visible` predicate, evaluated in
 *   SQL with the read), and, for an Origin Kind whose Data Class is sensitive, the viewer holds the
 *   class's read Permission. A plan of an Origin Kind nobody registered is reached by nobody.
 * - **Manage**: visible and holding the Origin Kind's Permission, or being the plan's owner.
 * - **Summary**: owning one of its actions, once it is no longer a draft: the plan's summary and
 *   one's own actions, nothing else.
 *
 * Being listed opens nothing: the Origin Kind's page checks its own access.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, exists, inArray, ne, or, sql } from 'drizzle-orm';
import { isSensitiveDataClass } from '../../db/schema/columns';
import { classPermission, linkedPersonOf } from '../access';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { type OriginKind, type PlanColumns, originKindOf, registeredOriginKinds } from './registry';
import { actionPlansAction, actionPlansPlan } from './schema';

export type PlanAccess = 'manage' | 'view' | 'summary';

const columns: PlanColumns = {
  id: actionPlansPlan.id,
  originRef: actionPlansPlan.originRef,
  ownerPersonId: actionPlansPlan.ownerPersonId,
  scopeKind: actionPlansPlan.scopeKind,
  legalEntityId: actionPlansPlan.legalEntityId,
  unitId: actionPlansPlan.unitId,
  state: actionPlansPlan.state,
};

const FALSE = sql`false`;
const TRUE = sql`true`;

/** Whether the viewer may read the text of an Origin Kind's plans at all (its class Permission). */
function readsClass(ctx: OperationContext, kind: OriginKind): boolean {
  if (!isSensitiveDataClass(kind.dataClass)) return true;
  const permission = classPermission(kind.dataClass, 'read');
  return permission !== null && ctx.can(permission as PermissionCode);
}

/** The condition "the Origin Kind lets the viewer see this plan", over every registered kind. */
async function visibleCondition(ctx: OperationContext): Promise<SQL> {
  const branches: SQL[] = [];
  for (const kind of registeredOriginKinds()) {
    if (!readsClass(ctx, kind)) continue;
    const answer = await kind.visible(ctx, columns);
    if (answer === false) continue;
    branches.push(and(eq(actionPlansPlan.originKind, kind.code), answer === true ? TRUE : answer)!);
  }
  return branches.length === 0 ? FALSE : or(...branches)!;
}

/** The three reasons a viewer reaches a plan, as SQL columns of a read, and the condition that one holds. */
export interface Reach {
  readonly me: Id | null;
  readonly visible: SQL<boolean>;
  readonly owner: SQL<boolean>;
  readonly actionOwner: SQL<boolean>;
  /** Registered Origin Kind and one of the three. */
  readonly where: SQL;
}

export async function reachOf(ctx: OperationContext): Promise<Reach> {
  const me = await linkedPersonOf(ctx);
  const visible = await visibleCondition(ctx);
  const owner = me ? eq(actionPlansPlan.ownerPersonId, me) : FALSE;
  const actionOwner = me
    ? and(
      ne(actionPlansPlan.state, 'draft'),
      exists(ctx.tx.select({ one: sql`1` }).from(actionPlansAction).where(and(
        eq(actionPlansAction.organizationId, actionPlansPlan.organizationId),
        eq(actionPlansAction.planId, actionPlansPlan.id),
        eq(actionPlansAction.ownerPersonId, me),
      ))),
    )!
    : FALSE;
  const codes = registeredOriginKinds().map(kind => kind.code);
  const registered = codes.length === 0 ? FALSE : inArray(actionPlansPlan.originKind, codes);
  return {
    me,
    visible: sql<boolean>`(${visible})`,
    owner: sql<boolean>`(${owner})`,
    actionOwner: sql<boolean>`(${actionOwner})`,
    where: and(registered, or(visible, owner, actionOwner))!,
  };
}

/** How a viewer reaches a plan, from the three flags of its row. */
export function accessOf(ctx: OperationContext, row: { originKind: string; visible: boolean; owner: boolean; actionOwner: boolean }): PlanAccess | null {
  const kind = originKindOf(row.originKind);
  if (!kind) return null;
  if (row.owner || (row.visible && ctx.can(kind.managePermission))) return 'manage';
  if (row.visible) return 'view';
  return row.actionOwner ? 'summary' : null;
}

/** How the viewer reaches one plan, or `null`. */
export async function accessToPlan(ctx: OperationContext, planId: Id): Promise<{ access: PlanAccess | null; me: Id | null }> {
  const reach = await reachOf(ctx);
  const [row] = await ctx.tx.select({
    originKind: actionPlansPlan.originKind,
    visible: reach.visible,
    owner: reach.owner,
    actionOwner: reach.actionOwner,
  }).from(actionPlansPlan).where(and(eq(actionPlansPlan.organizationId, ctx.organization.id), eq(actionPlansPlan.id, planId), reach.where));
  return { access: row ? accessOf(ctx, row) : null, me: reach.me };
}
