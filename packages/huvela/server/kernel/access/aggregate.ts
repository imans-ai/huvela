/**
 * Aggregate reads (ADR 0161): what the `analytics` kernel asks before it evaluates a Metric, opens
 * a stored result or shares an evaluation between recipients.
 *
 * - `readAggregate(ctx, request)`: the caller writes its aggregate query once with the given
 *   `where`; the module decides the basis (`row_level` over the rules that carry every class of
 *   the facts, else `aggregate` under one Grant carrying the Metric's Aggregate Entitlement, never
 *   both), runs the query and logs the read as `aggregate` in the access log. No row comes back
 *   through it: the caller's query returns aggregates.
 * - `covers(ctx, { capability, scope, classes, entitlement? })`: whether one Grant holds the whole
 *   scope for those classes (row-level) or, when named, under that entitlement.
 * - `accessSignature(ctx)`: a stable hash of what the actor may see (`domain/signature.ts`).
 *
 * Hidden: the actor's stage (a capability it does not open is refused, as for rows); the choice of basis and of the one Grant; Grants never combined; break-glass never
 * carrying an aggregate code or the diversity code; the Acceptance a constrained Grant waits for;
 * the class Permissions a row-level basis needs and an entitlement does not.
 */
import { createHash } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../db/schema/columns';
import { type QueryDescriptor, writeAccessLog } from '../audit';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id, SubjectKind } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { acceptedGrantIds } from './acceptance';
import { SHARED_CAPABILITIES, capabilityRegistrations } from './capabilities';
import { accessContext } from './context';
import { type AccessScope, type AggregateBasis, coveringRule, entitlementGrants, rowLevelRules } from './domain/aggregate';
import { type AllowedBy, CLASS_PERMISSIONS, type CandidateRule, grantPopulation } from './domain/rules';
import { signatureContent } from './domain/signature';
import { noAccess } from './errors';
import { type SubjectColumns, candidatesFor, openScope, predicateOf, refuseStage, whereOf } from './population';

export type { AccessScope, AggregateBasis } from './domain/aggregate';

export interface AggregateRead<T> {
  /** The capability the read uses: the engine's own (`huvela.insights.view`). */
  readonly capability: PermissionCode;
  /** The Aggregate Entitlement the Metric declares (`huvela.people_cost.view`); none: rows only. */
  readonly entitlement?: PermissionCode | null;
  /** A guarded release whose sensitive rules apply even to holders of the underlying rows. */
  readonly requireEntitlement?: boolean;
  /** Every Data Class of the facts the aggregate is computed from. */
  readonly classes: readonly DataClass[];
  readonly subject: SubjectColumns;
  /** The kind of the facts' subjects, for the access log. */
  readonly subjectKind: SubjectKind | string;
  /** The Standard Scope of the cell: then one Grant must hold all of it. */
  readonly scope?: AccessScope | null;
  /** The query's parameters (Metric, version, dimensions; codes and ids, never values), for the access log. */
  readonly describe?: QueryDescriptor;
  readonly logAllClasses?: boolean;
  /** The caller's aggregate query: `where` goes into its condition. */
  query(scope: { readonly where: SQL; readonly basis: AggregateBasis }): Promise<T>;
}

export interface AggregateResult<T> {
  readonly basis: AggregateBasis;
  /** The rules the aggregate was read under: the row-level ones, or the one entitled Grant. */
  readonly allowedBy: readonly AllowedBy[];
  readonly value: T;
}

interface Used {
  readonly basis: AggregateBasis;
  readonly rules: readonly CandidateRule[];
}

/**
 * Reads an aggregate of personal data. Without the capability it is `no_permission`; when no rule
 * carries the classes row-level and no Grant carries the entitlement (over the whole scope, when
 * one is given) it is `no_access` (`aggregate_not_covered`).
 */
export async function readAggregate<T>(ctx: OperationContext, request: AggregateRead<T>): Promise<AggregateResult<T>> {
  const scope = await openScope(ctx, { capability: request.capability, action: 'read', purpose: 'read', selfOnly: false, subject: request.subject });
  refuseStage(scope);
  const rowLevel = request.requireEntitlement ? [] : rowLevelRules(scope.rules.map(item => item.rule), request.classes);
  const entitled = request.entitlement
    ? entitlementGrants({
        capability: request.capability,
        entitlement: request.entitlement,
        can: code => ctx.can(code as PermissionCode),
        grants: scope.context.grants,
        acceptedGrantIds: scope.accepted,
        now: ctx.clock.now(),
      })
    : [];
  const entitledRule = (index: number): CandidateRule | null => {
    const grant = entitled[index];
    return grant ? { key: `grant:${grant.id}`, allowedBy: { grantId: grant.id }, population: grantPopulation(grant), classes: [] } : null;
  };

  let used: Used | null = null;
  if (request.scope) {
    const decision = coveringRule({ rowLevel, entitled, scope: request.scope });
    if (decision?.basis === 'row_level') used = { basis: 'row_level', rules: rowLevel };
    if (decision?.basis === 'aggregate') {
      const index = entitled.findIndex(grant => 'grantId' in decision.allowedBy && grant.id === decision.allowedBy.grantId);
      const rule = entitledRule(index);
      if (rule) used = { basis: 'aggregate', rules: [rule] };
    }
  }
  else if (rowLevel.length > 0) {
    used = { basis: 'row_level', rules: rowLevel };
  }
  else {
    const rule = entitledRule(0);
    if (rule) used = { basis: 'aggregate', rules: [rule] };
  }
  if (!used) throw noAccess('aggregate_not_covered');

  const rules = [];
  for (const rule of used.rules) {
    const found = scope.rules.find(item => item.rule.key === rule.key);
    rules.push({ rule, predicate: found ? found.predicate : await predicateOf(ctx, scope.context, rule, request.subject, request.capability) });
  }
  const value = await request.query({ where: whereOf({ rules }), basis: used.basis });
  for (const rule of used.rules) {
    await writeAccessLog(ctx, {
      allowedBy: rule.allowedBy,
      access: 'aggregate',
      logAllClasses: request.logAllClasses === true,
      dataClasses: request.classes,
      subjects: {
        kind: request.subjectKind,
        ids: [],
        query: { capability: request.capability, entitlement: request.entitlement ?? null, basis: used.basis, ...request.describe },
      },
    });
  }
  return { basis: used.basis, allowedBy: used.rules.map(rule => rule.allowedBy), value };
}

export interface CoverRequest {
  /** The capability the stored result was evaluated under. */
  readonly capability: PermissionCode;
  readonly scope: AccessScope;
  /** Every Data Class the result was computed from. */
  readonly classes: readonly DataClass[];
  /** The Aggregate Entitlement the result was read under, if any. */
  readonly entitlement?: PermissionCode | null;
  readonly requireEntitlement?: boolean;
}

/**
 * Whether the actor's access now covers a whole scope (opening a stored result): one Grant whose
 * population holds all of it and that carries every class row-level, or, when an entitlement is
 * named, carries it. The derived rules never cover a scope; a part is not enough; a capability the
 * actor's stage does not open covers nothing.
 */
export async function covers(ctx: OperationContext, request: CoverRequest): Promise<boolean> {
  if (!ctx.can(request.capability)) return false;
  const { context, candidates, accepted, outsideStage } = await candidatesFor(ctx, { capability: request.capability, action: 'read', purpose: 'read', selfOnly: false });
  if (outsideStage) return false;
  const entitled = request.entitlement
    ? entitlementGrants({
        capability: request.capability,
        entitlement: request.entitlement,
        can: code => ctx.can(code as PermissionCode),
        grants: context.grants,
        acceptedGrantIds: accepted,
        now: ctx.clock.now(),
      })
    : [];
  return coveringRule({ rowLevel: request.requireEntitlement ? [] : rowLevelRules(candidates, request.classes), entitled, scope: request.scope }) !== null;
}

/** The relationships reporting to the actor's today at every level; none without a people port. */
async function reportingLineOf(ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate): Promise<Id[]> {
  const found: Id[] = [];
  for (const managerRelationshipId of relationshipIds) {
    try {
      found.push(...await people(ctx).reports(ctx, { managerRelationshipId, on, depth: Number.POSITIVE_INFINITY }));
    }
    catch (error) {
      if (HuvelaError.is(error, 'unsupported')) return [];
      throw error;
    }
  }
  return found;
}

/**
 * A stable hash of what the actor may see: the analytics cache keys on it, recipients with the same
 * one share an evaluation, and a Delivery pauses when its owner's changes. It changes when a Grant,
 * a Host Permission this module knows or a derived rule's result (the linked Person, their
 * relationships, their reporting line) changes, and not otherwise.
 */
export async function accessSignature(ctx: OperationContext): Promise<string> {
  const context = await accessContext(ctx);
  const now = ctx.clock.now();
  const accepted = await acceptedGrantIds(ctx, { grants: context.grants, personId: context.personId, now });
  const known = new Set<string>([
    ...Object.keys(SHARED_CAPABILITIES),
    ...capabilityRegistrations().map(item => item.code),
    ...Object.values(CLASS_PERMISSIONS).flatMap(codes => (codes ? [codes.read, codes.write] : [])),
    ...context.grants.flatMap(grant => [...grant.capabilities, ...(grant.aggregateEntitlements ?? [])]),
  ]);
  const content = signatureContent({
    stage: context.stage,
    personId: context.personId,
    relationshipIds: context.relationshipIds,
    reportingLine: await reportingLineOf(ctx, context.relationshipIds, context.today),
    permissions: [...known].filter(code => ctx.can(code as PermissionCode)),
    grants: context.grants,
    acceptedGrantIds: accepted,
    now,
  });
  return createHash('sha256').update(content).digest('hex');
}
