/**
 * Who reaches an Opening (ADR 0071, ADR 0174). An Opening is not about a Person:
 *
 * - A Grant for `huvela.recruiting.view` reaches the Openings inside its Legal Entities and units
 *   (`scopesOf`). A confidential Opening contributes nothing to ordinary Grants: only a Grant for
 *   `huvela.recruiting.confidential_view` over its place reaches it that way.
 * - Its hiring team reaches it through the `recruiting.hiring_team` Involvement Rule, under
 *   `huvela.recruiting.participate`, as of today and in its role. The rule is evaluated by the access
 *   module (`readWithAccess`): an Opening's own id stands in the person column, so no person rule
 *   matches it, and only rows read under the rule count.
 */
import { type SQL, and, eq, inArray, or } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { CONFIDENTIAL_VIEW, PARTICIPATE, RECRUITING_VIEW } from '../configuration/kinds';
import { grantScopes } from '../requisitions/scope';
import { HIRING_TEAM_RULE, openingKind } from './kinds';
import { recruitingOpening } from './schema';

/** The Openings the actor's current hiring-team memberships reach, with the role each is read under. */
export async function involvedOpenings(ctx: OperationContext, ids?: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (!ctx.can(PARTICIPATE)) return new Map();
  if (ids !== undefined && ids.length === 0) return new Map();
  const rows = await readWithAccess(ctx, {
    capability: PARTICIPATE,
    subjectKind: openingKind,
    subject: { person: recruitingOpening.id, record: recruitingOpening.id },
    tables: recruitingOpening,
    query: async ({ where, select }) => ctx.tx.select({ id: recruitingOpening.id, ...select }).from(recruitingOpening)
      .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), ids ? inArray(recruitingOpening.id, [...ids]) : undefined, where)),
  });
  return new Map(rows.flatMap(row => (row.accessInvolvement?.rule === HIRING_TEAM_RULE ? [[row.id, row.accessInvolvement.role] as const] : [])));
}

/** The Openings inside the actor's Grants: ordinary ones under `view`, confidential ones also under `confidential_view`. */
export async function grantWhere(ctx: OperationContext): Promise<SQL | null> {
  const view = await grantScopes(ctx, RECRUITING_VIEW);
  if (!view || view.scopes.length === 0) return null;
  const place = { legalEntity: recruitingOpening.legalEntityId, unit: recruitingOpening.unitId };
  const confidential = await grantScopes(ctx, CONFIDENTIAL_VIEW);
  const ordinary = and(eq(recruitingOpening.confidential, false), view.where(place))!;
  if (!confidential || confidential.scopes.length === 0) return ordinary;
  return or(ordinary, and(eq(recruitingOpening.confidential, true), view.where(place), confidential.where(place)))!;
}

/** Whether a Grant reaches this Opening (rather than the team rule alone). */
export async function inGrants(ctx: OperationContext, id: Id): Promise<boolean> {
  const scope = await grantWhere(ctx);
  if (scope === null) return false;
  const [row] = await ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.id, id), scope));
  return row !== undefined;
}
