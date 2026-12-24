/**
 * Grant scopes for records that are not about a Person (ADR 0174): a requisition, an
 * Opening, a goal cycle of a unit. `scopesOf(ctx, { capability })` returns, for each of the actor's
 * Grants that gives the capability now, its Legal Entities and its units with every unit under them
 * today, and a condition over the record's own Legal Entity and unit columns that holds inside one
 * Grant's scope (a Grant's Legal Entities and units together, as for a person; two Grants never
 * combined).
 *
 * It covers Grants only: reach through the self, reporting-line or an Involvement Rule is per
 * subject and is not included, and so is a Grant over an area's population kind. Hidden: the
 * capability's Host Permission (`no_permission` without it), the actor's Actor Stage (outside it,
 * no scope), Grants not in force or waiting for their holder's Acceptance, break-glass never
 * carrying the codes it is denied, and the unit tree, read through `units.ts` (served by `org` from
 * the composition root; `unsupported` when a Grant names units and nobody serves it).
 */
import { type SQL, and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import { acceptedGrantIds } from './acceptance';
import { capabilityStages } from './capabilities';
import { employmentOf, grantsOf, linkedPerson } from './context';
import { grantCarries, grantInForce, needsAcceptance } from './domain/rules';
import { stageAllows } from './domain/stage';
import { accessToday } from './kinds';
import { candidatesFor } from './population';
import { accessGrant, accessProfileVersion } from './schema';
import { unitsUnder } from './units';
import type { DataClass } from '../../db/schema/columns';

/** One Grant's scope. */
export interface GrantScope {
  readonly grantId: Id;
  /** null: every Legal Entity. */
  readonly legalEntityIds: readonly Id[] | null;
  /** null: every unit; otherwise the Grant's units and every unit under them today. */
  readonly unitIds: readonly Id[] | null;
}

/** The record's own columns a scope condition is written over. */
export interface ScopeColumns {
  readonly legalEntity?: AnyPgColumn | null;
  readonly unit?: AnyPgColumn | null;
}

export interface GrantScopes {
  /** One per Grant giving the capability now, by Grant id; none: no Grant reaches any record. */
  readonly scopes: readonly GrantScope[];
  /**
   * A condition on the record's Legal Entity and unit columns: the record lies inside one Grant's
   * scope. A Grant limited to Legal Entities or units reaches no record without that column.
   */
  where(columns: ScopeColumns): SQL;
}

function scopeWhere(scope: GrantScope, columns: ScopeColumns): SQL {
  const parts: SQL[] = [];
  if (scope.legalEntityIds !== null) {
    parts.push(columns.legalEntity && scope.legalEntityIds.length > 0 ? inArray(columns.legalEntity, [...scope.legalEntityIds]) : sql`false`);
  }
  if (scope.unitIds !== null) {
    parts.push(columns.unit && scope.unitIds.length > 0 ? inArray(columns.unit, [...scope.unitIds]) : sql`false`);
  }
  if (parts.length === 0) return sql`true`;
  return sql`(${sql.join(parts, sql` and `)})`;
}

async function expandScope(ctx: OperationContext, on: LocalDate, grantId: Id, population: Pick<GrantScope, 'legalEntityIds' | 'unitIds'>): Promise<GrantScope> {
  return {
    grantId,
    legalEntityIds: population.legalEntityIds === null ? null : [...population.legalEntityIds].sort(),
    unitIds: population.unitIds === null ? null : await unitsUnder(ctx, population.unitIds, on),
  };
}

/**
 * Candidate Host Users for reference-only notices about structurally scoped records. Returns, per
 * user and capability, the same in-force structural Grant scopes as `scopesOf`. This does not
 * impersonate the recipient or assert a Host Permission: the Host session is checked on read.
 */
export async function structuralGrantHolders(ctx: OperationContext, capabilities: readonly PermissionCode[], options: { standingClass?: DataClass } = {}): Promise<ReadonlyMap<string, ReadonlyMap<PermissionCode, readonly GrantScope[]>>> {
  if (capabilities.length === 0) return new Map();
  const now = ctx.clock.now();
  const today = accessToday(ctx);
  const users = await ctx.tx.selectDistinct({ userId: accessGrant.hostUserId }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      isNull(accessGrant.populationKind),
      lte(accessGrant.startsAt, now),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(...capabilities.map(capability => sql`${accessProfileVersion.capabilities} @> ${JSON.stringify([capability])}::jsonb`)),
    ));
  const holders = new Map<string, ReadonlyMap<PermissionCode, readonly GrantScope[]>>();
  for (const { userId } of users) {
    const personId = await linkedPerson(ctx, userId);
    const stage = personId === null ? null : (await employmentOf(ctx, personId, today)).stage;
    const eligible = capabilities.filter(capability => stageAllows(capabilityStages(capability), stage));
    if (eligible.length === 0) continue;
    const grants = (await grantsOf(ctx, userId)).filter(grant => !grant.populationKind && grantInForce(grant, now)
      && eligible.some(capability => grantCarries(grant, capability)));
    const accepted = await acceptedGrantIds(ctx, { grants, personId, now });
    const scopes = new Map<PermissionCode, GrantScope[]>();
    for (const grant of grants) {
      if (options.standingClass && (grant.kind === 'break_glass' || grant.resource || grant.constraints?.excludeOwnLine || !grant.dataClasses.includes(options.standingClass))) continue;
      if (needsAcceptance(grant) && !accepted.includes(grant.id)) continue;
      const scope = await expandScope(ctx, today, grant.id, grant);
      for (const capability of eligible) {
        if (grantCarries(grant, capability)) scopes.set(capability, [...(scopes.get(capability) ?? []), scope]);
      }
    }
    if (scopes.size > 0) holders.set(userId, scopes);
  }
  return holders;
}

/**
 * The Legal Entities and units of the actor's Grants for one capability, and the condition that
 * filters records by them. `no_permission` without the capability.
 */
export async function scopesOf(ctx: OperationContext, input: { readonly capability: PermissionCode }): Promise<GrantScopes> {
  const { context, candidates, outsideStage } = await candidatesFor(ctx, { capability: input.capability, action: 'read', purpose: 'read', selfOnly: false });
  const scopes: GrantScope[] = [];
  if (!outsideStage) {
    for (const candidate of candidates) {
      const population = candidate.population;
      if (population.kind !== 'grant' || !('grantId' in candidate.allowedBy)) continue;
      // An area Grant reaches the people its area assigns, never records by their Legal Entity or
      // unit.
      if (population.populationKind) continue;
      scopes.push(await expandScope(ctx, context.today, candidate.allowedBy.grantId, population));
    }
  }
  return {
    scopes,
    where: columns => (scopes.length === 0 ? sql`false` : or(...scopes.map(scope => scopeWhere(scope, columns)))!),
  };
}
