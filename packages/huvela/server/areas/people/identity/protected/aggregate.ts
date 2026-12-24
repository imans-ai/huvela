/**
 * `protectedAggregate`: Composition Releases (ADR 0161 item 3, ADR 0063). The only way a protected
 * characteristic (a Voluntary Self-identification answer or a Statutory Declaration value) leaves
 * the people area: as the suppressed cells of a release over a cohort the people area builds
 * itself, for one closed purpose, the same for every reader.
 *
 * ```ts
 * const release = await protectedAggregate(ctx, {
 *   purpose: 'workforce_composition',          // the stock at a quarter end
 *   scope: { kind: 'legal_entity', legalEntityId },
 *   dimension: 'self_identification.race',     // or 'statutory_declaration.<field>'
 *   by: 'kind',                                // optional: 'legal_entity' | 'kind'
 *   period: '2026-Q3',
 * });
 * // { outcome: 'released' | 'insufficient' | 'stands' | 'withheld', cells: [{ category, by, decision, reason, count }], ... }
 * ```
 *
 * `workforce_flows` takes `flow: 'hires' | 'exits'` and a closed year (`period: '2025'`); exits
 * take only Statutory Declaration dimensions.
 *
 * - **Who.** A reader needs `huvela.insights.view` with one Grant that carries the Aggregate
 *   Entitlement `huvela.insights.diversity_view` over the whole scope (the access kernel decides,
 *   never combining Grants; break-glass carries no entitlement). A Grant carrying `protected` row
 *   by row opens nothing here: a release is aggregate-only. Each call is logged in the access log
 *   as an aggregate read of `protected` with its purpose, scope, dimension and period, and audited.
 * - **The cohort** is built here, never passed in: relationships that count as headcount, active
 *   at the quarter end (composition), or started or ended in the year (flows), in the scope;
 *   distinct Persons, each counted once (the earliest such relationship). The caller passes no rows.
 * - **The release** is decided by the `disclosure` kernel (`domain/releases.ts`): minimum five,
 *   complementary suppression, a hidden cell never a number.
 * - **The Release Ledger.** A release of a period is stored with the Person ids it counted and
 *   is never recomputed: asking again returns it. Against the nearest stored release of the same
 *   series, the same Persons or fewer than five in or out and that release stands; otherwise a
 *   cell whose own members changed by fewer than five is hidden. A Legal Entity whose Organization
 *   has between one and four Persons more in some category is withheld.
 *
 * What it does not guarantee (ADR 0161 item 5): background knowledge, a database owner, outside
 * data, the full linear-combination problem, a change of answer inside an unchanged population,
 * or releases further apart than the nearest one. It is preliminary suppression, not a proof.
 */
import { createHash } from 'node:crypto';
import { type SQL, and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { readAggregate } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { minimumOf } from '../../../../kernel/disclosure';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import { Id, newId } from '../../../../kernel/ids';
import { getLegalEntity, listLegalEntities } from '../../../../kernel/structure';
import type { Instant, LocalDate } from '../../../../kernel/time';
import type { RelationshipKind } from '../../relationships/core/domain/traits';
import { traitsMany } from '../../relationships/core/reads';
import { peopleRelationship } from '../../relationships/core/schema';
import { identityFor } from '../persons/identity';
import { personKind } from '../persons/kinds';
import { SELF_IDENTIFICATION_OPTIONS, answerState } from './domain/protected';
import {
  DECLINED, NOT_ASKED, OPEN_DIMENSIONS, RELEASE_MINIMUM, type OpenDimension, type ProtectedDimension, type ReleaseMember, type ReleasePeriod, categoriesOf, decideRelease,
  differsTooLittleFromParent, parseDimension, periodClosed, quarterPeriod, standingReason, yearPeriod,
} from './domain/releases';
import { aggregateOnly, refuse } from './errors';
import { protectedReleaseKind, protectedToday } from './kinds';
import { type PayEquityAggregateInput, type PayEquityAggregateView, payEquityAggregate } from './pay-equity';
import {
  type ProtectedPurpose, type ReleaseFlow, type ReleaseOutcome, type StoredReleaseCell, peopleProtectedRelease, peopleSelfIdentification,
  peopleStatutoryDeclaration,
} from './schema';

/** The engine's capability and the Aggregate Entitlement a Composition Release is read under. */
const INSIGHTS_VIEW = 'huvela.insights.view';
const DIVERSITY_VIEW = 'huvela.insights.diversity_view';

/** A Standard Scope (an Establishment or a unit with its descendants waits; see the closing notes). */
export type ReleaseScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'legal_entity'; readonly legalEntityId: Id };

interface CommonInput {
  readonly scope: ReleaseScope;
  /** `self_identification.<question>` or `statutory_declaration.<field>`. */
  readonly dimension: string;
  /** At most one open dimension. */
  readonly by?: OpenDimension | null;
  /** `2026-Q3` for `workforce_composition`, `2025` for `workforce_flows`. */
  readonly period: string;
}

export type ProtectedAggregateInput
  = | (CommonInput & { readonly purpose: 'workforce_composition' })
    | (CommonInput & { readonly purpose: 'workforce_flows'; readonly flow: ReleaseFlow });

export interface CompositionReleaseView {
  readonly id: Id;
  readonly purpose: ProtectedPurpose;
  readonly scope: ReleaseScope;
  readonly dimension: string;
  readonly by: OpenDimension | null;
  readonly flow: ReleaseFlow | null;
  readonly period: string;
  /** The last day of the period. */
  readonly referenceOn: LocalDate;
  readonly outcome: ReleaseOutcome;
  /** Why it stands (`unchanged`, `small_change`) or is withheld (`parent_difference`). */
  readonly reason: string | null;
  /** For `stands`: the release that stands for this period ("the release of <date> stands"). */
  readonly standing: { readonly id: Id; readonly period: string; readonly releasedAt: Instant } | null;
  readonly minimum: number;
  readonly algorithm: string;
  /** When this period's answer was stored. */
  readonly releasedAt: Instant;
  /** The cells were cleared because a counted Person withdrew consent. */
  readonly erased: boolean;
  /** The suppressed cells (of the standing release, when it stands); none when withheld or erased. */
  readonly cells: readonly StoredReleaseCell[];
}

interface Request {
  readonly purpose: ProtectedPurpose;
  readonly flow: ReleaseFlow | null;
  readonly scope: ReleaseScope;
  readonly dimension: ProtectedDimension;
  readonly by: OpenDimension | null;
  readonly period: ReleasePeriod;
  readonly series: string;
  readonly categories: readonly string[];
}

/** Internal purpose: recruiting supplies its complete, disjoint stage cohorts for a closed quarter. */
export interface RecruitingAggregateInput {
  readonly purpose: 'recruiting_funnel';
  readonly dimension: string;
  readonly period: string;
  readonly cohort: readonly { readonly personId: Id; readonly stage: string }[];
}

/** The rule recorded on a release withheld because its scope differs too little from its parent. */
const PARENT_DIFFERENCE_RULE = 'people.parent_difference.v1';

async function resolveRequest(ctx: CommandContext, input: ProtectedAggregateInput): Promise<Request> {
  const dimension = parseDimension(input.dimension);
  if (!dimension) throw refuse('invalid_input', 'unknown_dimension', ['dimension']);
  const by = input.by ?? null;
  if (by !== null && !OPEN_DIMENSIONS.includes(by)) throw refuse('invalid_input', 'unknown_open_dimension', ['by']);
  const flow = input.purpose === 'workforce_flows' ? input.flow : null;
  if (input.purpose === 'workforce_flows' && flow !== 'hires' && flow !== 'exits') throw refuse('invalid_input', 'unknown_flow', ['flow']);
  // Exits are released only for Statutory Declaration dimensions.
  if (flow === 'exits' && dimension.source !== 'statutory_declaration') throw refuse('domain_rule_violated', 'exits_statutory_only', ['dimension']);
  const period = input.purpose === 'workforce_composition' ? quarterPeriod(input.period) : yearPeriod(input.period);
  if (!period) throw refuse('invalid_input', 'unknown_period', ['period']);
  if (!periodClosed(period, protectedToday(ctx))) throw refuse('domain_rule_violated', 'period_not_closed', ['period']);
  const scope: ReleaseScope = input.scope.kind === 'organization' ? { kind: 'organization' } : { kind: 'legal_entity', legalEntityId: input.scope.legalEntityId };
  let categories: readonly string[] = categoriesOf(dimension);
  if (dimension.source === 'statutory_declaration') {
    const entities = scope.kind === 'organization' ? await listLegalEntities(ctx, { includeInactive: true }) : [await getLegalEntity(ctx, { id: scope.legalEntityId })];
    const codes: string[] = [];
    let offered = false;
    for (const entity of entities) {
      const field = identityFor(entity.country, period.until).port.declarationFields.find(item => item.code === dimension.field);
      if (!field) continue;
      offered = true;
      codes.push(...field.codes.map(item => item.code));
    }
    if (!offered) throw refuse('invalid_input', 'unknown_dimension', ['dimension']);
    categories = categoriesOf(dimension, codes);
  }
  else if (scope.kind === 'legal_entity') {
    await getLegalEntity(ctx, { id: scope.legalEntityId });
  }
  const series = releaseSeries(input);
  return { purpose: input.purpose, flow, scope, dimension, by, period, series, categories };
}

// ---------------------------------------------------------------------------------------------
// The cohort

/** The relationship a Person is counted through, and the day their values are read on. */
interface Counted {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly startDate: LocalDate;
  readonly on: LocalDate;
}

const relationshipColumns = {
  personId: peopleRelationship.personId,
  relationshipId: peopleRelationship.id,
  legalEntityId: peopleRelationship.legalEntityId,
  kind: peopleRelationship.kind,
  startDate: peopleRelationship.startDate,
  endDate: peopleRelationship.endDate,
};

function scopeCondition(scope: ReleaseScope): SQL | undefined {
  return scope.kind === 'legal_entity' ? eq(peopleRelationship.legalEntityId, scope.legalEntityId) : undefined;
}

/** One relationship per Person: the earliest started, then the smallest id. */
function onePerPerson(rows: readonly Counted[]): Counted[] {
  const sorted = [...rows].sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.relationshipId < b.relationshipId ? -1 : 1));
  const byPerson = new Map<Id, Counted>();
  for (const row of sorted) if (!byPerson.has(row.personId)) byPerson.set(row.personId, row);
  return [...byPerson.values()];
}

/** Keeps the relationships that count as headcount on the day each is read on. */
async function countingAsHeadcount(ctx: CommandContext, rows: readonly Counted[]): Promise<Counted[]> {
  const byDay = new Map<LocalDate, Counted[]>();
  for (const row of rows) byDay.set(row.on, [...(byDay.get(row.on) ?? []), row]);
  const kept: Counted[] = [];
  for (const [date, list] of byDay) {
    const traits = await traitsMany(ctx, { relationshipIds: list.map(row => row.relationshipId), date });
    kept.push(...list.filter(row => traits.get(row.relationshipId)?.countsAsHeadcount === true));
  }
  return kept;
}

/** The cohort of a request in a scope: who is counted, through which relationship, read on which day. */
async function cohortOf(ctx: CommandContext, request: Request, scope: ReleaseScope, where: SQL | null): Promise<Counted[]> {
  const { from, until } = request.period;
  let condition: SQL | undefined;
  if (request.purpose === 'workforce_composition') {
    condition = and(lte(peopleRelationship.startDate, until), or(sql`${peopleRelationship.endDate} is null`, gte(peopleRelationship.endDate, until)));
  }
  else if (request.flow === 'hires') {
    condition = and(gte(peopleRelationship.startDate, from), lte(peopleRelationship.startDate, until));
  }
  else {
    condition = and(isNotNull(peopleRelationship.endDate), gte(peopleRelationship.endDate, from), lte(peopleRelationship.endDate, until));
  }
  const rows = await ctx.tx.select(relationshipColumns).from(peopleRelationship).where(and(
    eq(peopleRelationship.organizationId, ctx.organization.id),
    eq(peopleRelationship.recordState, 'confirmed'),
    condition,
    scopeCondition(scope),
    where ?? undefined,
  ));
  const counted = rows.map((row): Counted => {
    let on = until;
    if (request.flow === 'hires') on = row.startDate;
    if (request.flow === 'exits' && row.endDate) on = row.endDate;
    return { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, kind: row.kind, startDate: row.startDate, on };
  });
  return onePerPerson(await countingAsHeadcount(ctx, counted));
}

/**
 * Persons of an earlier release no longer in the cohort: counted through their latest relationship
 * in the scope, read on its last day or the period's end, whichever comes first.
 */
async function formerMembers(ctx: CommandContext, request: Request, personIds: readonly Id[]): Promise<Counted[]> {
  if (personIds.length === 0) return [];
  const rows = await ctx.tx.select(relationshipColumns).from(peopleRelationship).where(and(
    eq(peopleRelationship.organizationId, ctx.organization.id),
    inArray(peopleRelationship.personId, [...personIds]),
    eq(peopleRelationship.recordState, 'confirmed'),
    scopeCondition(request.scope),
  )).orderBy(desc(peopleRelationship.startDate), asc(peopleRelationship.id));
  const found = new Map<Id, Counted>();
  for (const row of rows) {
    if (found.has(row.personId)) continue;
    const on = row.endDate && row.endDate < request.period.until ? row.endDate : request.period.until;
    found.set(row.personId, { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, kind: row.kind, startDate: row.startDate, on });
  }
  return [...found.values()];
}

// ---------------------------------------------------------------------------------------------
// Joining the protected records (inside the people area only)

async function categoriesFor(ctx: CommandContext, dimension: ProtectedDimension, counted: readonly Counted[]): Promise<Map<Id, string>> {
  const out = new Map<Id, string>(counted.map(item => [item.personId, NOT_ASKED]));
  if (counted.length === 0) return out;
  const personIds = counted.map(item => item.personId);
  if (dimension.source === 'self_identification') {
    return selfIdentificationCategories(ctx, dimension.question, personIds);
  }
  // The declaration for the Legal Entity of the counted relationship, as declared on the day read.
  const rows = await ctx.tx.select({
    personId: peopleStatutoryDeclaration.personId,
    legalEntityId: peopleStatutoryDeclaration.legalEntityId,
    answer: peopleStatutoryDeclaration.answer,
    value: peopleStatutoryDeclaration.value,
    declaredOn: peopleStatutoryDeclaration.declaredOn,
  }).from(peopleStatutoryDeclaration)
    .where(and(
      eq(peopleStatutoryDeclaration.organizationId, ctx.organization.id),
      inArray(peopleStatutoryDeclaration.personId, personIds),
      eq(peopleStatutoryDeclaration.field, dimension.field),
    ))
    .orderBy(asc(peopleStatutoryDeclaration.declaredOn), asc(peopleStatutoryDeclaration.version), asc(peopleStatutoryDeclaration.createdAt));
  for (const item of counted) {
    let category = NOT_ASKED;
    for (const row of rows) {
      if (row.personId !== item.personId || row.legalEntityId !== item.legalEntityId || row.declaredOn > item.on) continue;
      category = row.answer === 'value' && row.value !== null ? row.value : DECLINED;
    }
    out.set(item.personId, category);
  }
  return out;
}

async function selfIdentificationCategories(ctx: CommandContext, question: typeof peopleSelfIdentification.$inferSelect['question'], personIds: readonly Id[]): Promise<Map<Id, string>> {
  const out = new Map<Id, string>();
  if (personIds.length > 0) {
    const rows = await ctx.tx.select({ personId: peopleSelfIdentification.personId, answer: peopleSelfIdentification.answer, value: peopleSelfIdentification.value })
      .from(peopleSelfIdentification)
      .where(and(
        eq(peopleSelfIdentification.organizationId, ctx.organization.id),
        inArray(peopleSelfIdentification.personId, [...personIds]),
        eq(peopleSelfIdentification.question, question),
      ));
    for (const row of rows) {
      const state = answerState(row);
      out.set(row.personId, state.state === 'value' ? state.value : state.state === 'declined' ? DECLINED : NOT_ASKED);
    }
  }
  return out;
}

async function membersOf(ctx: CommandContext, request: Request, counted: readonly Counted[]): Promise<ReleaseMember[]> {
  const categories = await categoriesFor(ctx, request.dimension, counted);
  return counted.map((item): ReleaseMember => ({
    personId: item.personId,
    category: categories.get(item.personId) ?? NOT_ASKED,
    by: request.by === 'legal_entity' ? item.legalEntityId : request.by === 'kind' ? item.kind : null,
  }));
}

// ---------------------------------------------------------------------------------------------
// The ledger

type ReleaseRow = typeof peopleProtectedRelease.$inferSelect;

const sameSeries = (ctx: OperationContext, request: Pick<Request, 'purpose' | 'series'>) => and(
  eq(peopleProtectedRelease.organizationId, ctx.organization.id),
  eq(peopleProtectedRelease.purpose, request.purpose),
  eq(peopleProtectedRelease.series, request.series),
);

async function releaseById(ctx: OperationContext, id: Id | null): Promise<ReleaseRow | null> {
  if (id === null) return null;
  const [row] = await ctx.tx.select().from(peopleProtectedRelease)
    .where(and(eq(peopleProtectedRelease.organizationId, ctx.organization.id), eq(peopleProtectedRelease.id, id)));
  return row ?? null;
}

/** The nearest stored releases of the series with their own population, before and after the period. */
async function neighbours(ctx: CommandContext, request: Request): Promise<{ before: ReleaseRow | null; after: ReleaseRow | null }> {
  const own = and(sameSeries(ctx, request), isNotNull(peopleProtectedRelease.members));
  const [before] = await ctx.tx.select().from(peopleProtectedRelease)
    .where(and(own, lt(peopleProtectedRelease.referenceOn, request.period.until)))
    .orderBy(desc(peopleProtectedRelease.referenceOn))
    .limit(1);
  const [after] = await ctx.tx.select().from(peopleProtectedRelease)
    .where(and(own, gt(peopleProtectedRelease.referenceOn, request.period.until)))
    .orderBy(asc(peopleProtectedRelease.referenceOn))
    .limit(1);
  return { before: before ?? null, after: after ?? null };
}

const populationHash = (ids: readonly string[]) => `sha256:${createHash('sha256').update(JSON.stringify(ids)).digest('hex')}`;

async function viewOf(ctx: OperationContext, row: ReleaseRow): Promise<CompositionReleaseView> {
  const standing = row.outcome === 'stands' ? await releaseById(ctx, row.standsOnId) : null;
  const source = standing ?? row;
  const erased = source.erasedAt !== null;
  return {
    id: row.id,
    purpose: row.purpose,
    scope: row.scopeKind === 'legal_entity' && row.scopeId ? { kind: 'legal_entity', legalEntityId: row.scopeId } : { kind: 'organization' },
    dimension: row.dimension,
    by: (row.byDimension as OpenDimension | null) ?? null,
    flow: row.flow ?? null,
    period: row.period,
    referenceOn: row.referenceOn,
    outcome: row.outcome,
    reason: row.reason ?? null,
    standing: standing ? { id: standing.id, period: standing.period, releasedAt: standing.releasedAt } : null,
    minimum: row.minimum,
    algorithm: row.algorithm,
    releasedAt: row.releasedAt,
    erased,
    cells: erased ? [] : source.cells ?? [],
  };
}

async function store(ctx: CommandContext, request: Request, values: {
  readonly outcome: ReleaseOutcome;
  readonly reason?: string | null;
  readonly standsOnId?: Id | null;
  readonly members?: readonly Id[] | null;
  readonly cells?: readonly StoredReleaseCell[] | null;
  readonly minimum: number;
  readonly algorithm: string;
}): Promise<ReleaseRow> {
  const id = newId();
  const members = values.members ? [...values.members].sort() : null;
  const [row] = await ctx.tx.insert(peopleProtectedRelease).values({
    id,
    organizationId: ctx.organization.id,
    purpose: request.purpose,
    series: request.series,
    scopeKind: request.scope.kind,
    scopeId: request.scope.kind === 'legal_entity' ? request.scope.legalEntityId : null,
    dimension: request.dimension.code,
    byDimension: request.by,
    flow: request.flow,
    period: request.period.code,
    referenceOn: request.period.until,
    outcome: values.outcome,
    reason: values.reason ?? null,
    standsOnId: values.standsOnId ?? null,
    members,
    memberCount: members ? members.length : null,
    populationHash: members ? populationHash(members) : null,
    cells: values.cells ?? null,
    minimum: values.minimum,
    algorithm: values.algorithm,
    releasedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.protected_release.stored',
    subject: { kind: protectedReleaseKind, id, ...(request.scope.kind === 'legal_entity' ? { legalEntityId: request.scope.legalEntityId } : {}) },
    changes: [{
      table: peopleProtectedRelease,
      id,
      fields: [
        { column: peopleProtectedRelease.purpose, to: request.purpose },
        { column: peopleProtectedRelease.dimension, to: request.dimension.code },
        { column: peopleProtectedRelease.period, to: request.period.code },
        { column: peopleProtectedRelease.outcome, to: values.outcome },
        peopleProtectedRelease.members,
        peopleProtectedRelease.cells,
      ],
    }],
  });
  return row!;
}

/** The release of one period: the stored one, or a new one decided and stored once. */
async function release(ctx: CommandContext, request: Request, where: SQL): Promise<CompositionReleaseView> {
  await lockReleaseLedger(ctx);
  const [existing] = await ctx.tx.select().from(peopleProtectedRelease)
    .where(and(sameSeries(ctx, request), eq(peopleProtectedRelease.period, request.period.code)));
  if (existing) {
    await recordAuditEvent(ctx, {
      action: 'people.protected_release.read',
      subject: { kind: protectedReleaseKind, id: existing.id, ...(existing.scopeId ? { legalEntityId: existing.scopeId } : {}) },
    });
    return viewOf(ctx, existing);
  }

  const counted = await cohortOf(ctx, request, request.scope, where);
  const members = await membersOf(ctx, request, counted);
  const ids = members.map(member => Id.parse(member.personId));
  const minimum = minimumOf({ family: RELEASE_MINIMUM });
  const { before, after } = await neighbours(ctx, request);
  for (const neighbour of [before, after]) {
    if (!neighbour?.members) continue;
    const because = standingReason(neighbour.members, ids, minimum);
    if (because) {
      return viewOf(ctx, await store(ctx, request, { outcome: 'stands', reason: because, standsOnId: neighbour.id, minimum: neighbour.minimum, algorithm: neighbour.algorithm }));
    }
  }

  if (request.scope.kind === 'legal_entity') {
    const parent = await membersOf(ctx, request, await cohortOf(ctx, request, { kind: 'organization' }, null));
    if (differsTooLittleFromParent(members, parent, minimum)) {
      return viewOf(ctx, await store(ctx, request, { outcome: 'withheld', reason: 'parent_difference', minimum, algorithm: PARENT_DIFFERENCE_RULE }));
    }
  }

  const previousRow = before ?? after;
  let previous: ReleaseMember[] | null = null;
  if (previousRow?.members) {
    const current = new Map(members.map(member => [member.personId, member]));
    const gone = previousRow.members.filter(id => !current.has(id));
    const former = await membersOf(ctx, request, await formerMembers(ctx, request, gone));
    const formerById = new Map(former.map(member => [member.personId, member]));
    previous = previousRow.members.flatMap((id) => {
      const member = current.get(id) ?? formerById.get(id);
      return member ? [member] : [];
    });
  }
  const decided = decideRelease({ members, categories: request.categories, crossed: request.by !== null, previous });
  return viewOf(ctx, await store(ctx, request, {
    outcome: decided.outcome,
    members: ids,
    cells: decided.cells.map(cell => ({ ...cell })),
    minimum: decided.minimum,
    algorithm: decided.algorithm,
  }));
}

/**
 * The Composition Release of a closed purpose, scope, protected dimension and period, as stored or
 * as decided now and stored once. Refused with `no_permission` without `huvela.insights.view`, with
 * `no_access` without one Grant carrying `huvela.insights.diversity_view` as an Aggregate
 * Entitlement over the whole scope; `invalid_input` for an unknown dimension, open dimension, flow
 * or period; `domain_rule_violated` for a period not closed or voluntary exits.
 */
async function withCompositionAccess<T>(ctx: OperationContext, input: ProtectedAggregateInput, query: (where: SQL) => Promise<T>): Promise<T> {
  const { scope, purpose, dimension, period } = input;
  const result = await readAggregate(ctx, {
    capability: INSIGHTS_VIEW,
    entitlement: DIVERSITY_VIEW,
    classes: ['protected'],
    subject: { person: peopleRelationship.personId, relationship: peopleRelationship.id, legalEntity: peopleRelationship.legalEntityId },
    subjectKind: personKind,
    scope: scope.kind === 'organization' ? {} : { legalEntityIds: [scope.legalEntityId] },
    describe: {
      purpose,
      scope: scope.kind === 'organization' ? 'organization' : `legal_entity:${scope.legalEntityId}`,
      dimension,
      by: input.by ?? null,
      flow: purpose === 'workforce_flows' ? input.flow : null,
      period,
    },
    query: async ({ where, basis }) => {
      if (basis !== 'aggregate') throw aggregateOnly();
      return query(where);
    },
  });
  return result.value;
}

const workforceAggregate = defineCommand('people.protectedAggregate', async (ctx, input: ProtectedAggregateInput): Promise<CompositionReleaseView> => {
  const request = await resolveRequest(ctx, input);
  return withCompositionAccess(ctx, input, where => release(ctx, request, where));
});

/** Insights' read path: no cohort or live protected records are read here, even on a miss. */
export async function readStoredComposition(ctx: OperationContext, input: ProtectedAggregateInput, published: boolean): Promise<CompositionReleaseView | null> {
  return withCompositionAccess(ctx, input, async () => {
    if (!published) return null;
    const series = releaseSeries(input);
    const [row] = await ctx.tx.select().from(peopleProtectedRelease)
      .where(and(sameSeries(ctx, { purpose: input.purpose, series }), eq(peopleProtectedRelease.period, input.period)));
    return row ? viewOf(ctx, row) : null;
  });
}

function releaseSeries(input: ProtectedAggregateInput): string {
  const { scope } = input;
  return JSON.stringify([scope.kind === 'organization' ? 'organization' : `legal_entity:${scope.legalEntityId}`, input.dimension,
    input.by ?? null, input.purpose === 'workforce_flows' ? input.flow : null]);
}

/** Closed publication plan. Only Organization releases are produced pending joint scope review. */
export async function prepareWorkforceComposition(ctx: CommandContext, period: string): Promise<void> {
  const quarter = quarterPeriod(period);
  if (!quarter) throw refuse('invalid_input', 'unknown_period', ['period']);
  const scope = { kind: 'organization' } as const;
  const voluntary = Object.keys(SELF_IDENTIFICATION_OPTIONS).map(key => `self_identification.${key}`);
  const statutory = new Set<string>();
  for (const entity of await listLegalEntities(ctx, { includeInactive: true })) {
    for (const field of identityFor(entity.country, quarter.until).port.declarationFields) statutory.add(`statutory_declaration.${field.code}`);
  }
  const inputs: ProtectedAggregateInput[] = [];
  for (const dimension of [...voluntary, ...statutory]) {
    inputs.push({ purpose: 'workforce_composition', scope, dimension, period });
    if (period.endsWith('-Q4')) {
      const year = period.slice(0, 4);
      inputs.push({ purpose: 'workforce_flows', flow: 'hires', scope, dimension, period: year });
      if (statutory.has(dimension)) inputs.push({ purpose: 'workforce_flows', flow: 'exits', scope, dimension, period: year });
    }
  }
  for (const input of inputs) {
    const request = await resolveRequest(ctx, input);
    await release(ctx, request, sql`true`);
  }
}

async function lockReleaseLedger(ctx: CommandContext): Promise<void> {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`people:composition-release:${ctx.organization.id}`}, 0))`);
}

const equityAggregate = defineCommand('people.protectedPayEquityAggregate', payEquityAggregate);

const recruitingAggregate = defineCommand('people.protectedRecruitingAggregate', async (ctx, input: RecruitingAggregateInput): Promise<CompositionReleaseView> => {
  const dimension = parseDimension(input.dimension);
  if (dimension?.source !== 'self_identification') throw refuse('invalid_input', 'unknown_dimension', ['dimension']);
  const period = quarterPeriod(input.period);
  if (!period) throw refuse('invalid_input', 'unknown_period', ['period']);
  if (!periodClosed(period, protectedToday(ctx))) throw refuse('domain_rule_violated', 'period_not_closed', ['period']);
  const request: Request = { purpose: input.purpose, scope: { kind: 'organization' }, dimension, by: null, flow: null, period, series: dimension.code, categories: categoriesOf(dimension) };
  const result = await readAggregate(ctx, {
    capability: 'huvela.recruiting.insights_view', entitlement: 'huvela.recruiting.insights_view', classes: ['protected'],
    subject: { person: peopleRelationship.personId }, subjectKind: personKind, scope: {},
    describe: { purpose: request.purpose, dimension: dimension.code, period: period.code },
    query: async ({ basis }) => {
      if (basis !== 'aggregate') throw aggregateOnly();
      // Serialise release creation across quarters of this dimension, including first release.
      await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([ctx.organization.id, request.purpose, request.series])}, 0))`);
      const [existing] = await ctx.tx.select().from(peopleProtectedRelease)
        .where(and(sameSeries(ctx, request), eq(peopleProtectedRelease.period, period.code)));
      if (existing) {
        await recordAuditEvent(ctx, { action: 'people.protected_release.read', subject: { kind: protectedReleaseKind, id: existing.id } });
        return viewOf(ctx, existing);
      }
      const cohort = new Map(input.cohort.map(({ personId, stage }) => [personId, stage]));
      const ids = [...cohort.keys()];
      const minimum = minimumOf({ family: RELEASE_MINIMUM });
      const earlier = await ctx.tx.select().from(peopleProtectedRelease).where(and(sameSeries(ctx, request), isNotNull(peopleProtectedRelease.members)))
        .orderBy(desc(peopleProtectedRelease.referenceOn));
      for (const prior of earlier) {
        const reason = standingReason(prior.members ?? [], ids, minimum);
        if (reason) return viewOf(ctx, await store(ctx, request, { outcome: 'stands', standsOnId: prior.id, reason, minimum, algorithm: prior.algorithm }));
      }
      // The common ledger keeps IDs but not their historical stage. Do not release overlapping
      // stage partitions when the historical per-cell member change cannot be proved safe.
      if (earlier.some(prior => prior.members?.some(id => cohort.has(id)))) {
        return viewOf(ctx, await store(ctx, request, { outcome: 'withheld', reason: 'overlapping_stage_cohort', minimum, algorithm: 'people.stage_overlap.v1' }));
      }
      const categories = await selfIdentificationCategories(ctx, dimension.question, ids);
      const decided = decideRelease({ members: ids.map(personId => ({ personId, category: categories.get(personId) ?? NOT_ASKED, by: cohort.get(personId) ?? null })), categories: request.categories, crossed: true });
      return viewOf(ctx, await store(ctx, request, { ...decided, members: ids }));
    },
  });
  return result.value;
});

export function protectedAggregate(ctx: OperationContext, input: ProtectedAggregateInput | RecruitingAggregateInput): Promise<CompositionReleaseView>;
export function protectedAggregate(ctx: OperationContext, input: PayEquityAggregateInput): Promise<PayEquityAggregateView>;
export function protectedAggregate(ctx: OperationContext, input: ProtectedAggregateInput | PayEquityAggregateInput | RecruitingAggregateInput) {
  if (input.purpose === 'recruiting_funnel') return recruitingAggregate(ctx, input);
  return input.purpose === 'pay_equity' ? equityAggregate(ctx, input) : workforceAggregate(ctx, input);
}

/**
 * Inside the withdrawal of a Voluntary Self-identification: clears the cells of every stored
 * release over a Voluntary Self-identification question that counted the Person (ADR 0063,
 * "Consequences"). The Release Ledger keeps the Person ids, which hold no protected value, so a
 * later release is still compared with it.
 */
export async function eraseWithdrawnFromReleases(ctx: CommandContext, personId: Id): Promise<number> {
  // Serialize with preparation, so a computation using pre-withdrawal answers cannot publish
  // a new row just after the eraser looked for it.
  await lockReleaseLedger(ctx);
  const erased = await ctx.tx.update(peopleProtectedRelease)
    .set({ cells: null, erasedAt: ctx.clock.now(), version: sql`${peopleProtectedRelease.version} + 1` })
    .where(and(
      eq(peopleProtectedRelease.organizationId, ctx.organization.id),
      sql`${peopleProtectedRelease.dimension} like 'self\\_identification.%'`,
      sql`${peopleProtectedRelease.erasedAt} is null`,
      sql`${peopleProtectedRelease.members} @> ${JSON.stringify([personId])}::jsonb`,
    ))
    .returning({ id: peopleProtectedRelease.id });
  for (const row of erased) {
    await recordAuditEvent(ctx, {
      action: 'people.protected_release.erased',
      subject: { kind: protectedReleaseKind, id: row.id },
      changes: [{ table: peopleProtectedRelease, id: row.id, fields: [peopleProtectedRelease.cells, peopleProtectedRelease.erasedAt] }],
    });
  }
  return erased.length;
}

/** For an access request: the releases that counted the Person (no cell, no value). */
export async function exportReleaseMemberships(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select({
    purpose: peopleProtectedRelease.purpose,
    dimension: peopleProtectedRelease.dimension,
    period: peopleProtectedRelease.period,
    scopeKind: peopleProtectedRelease.scopeKind,
    scopeId: peopleProtectedRelease.scopeId,
    releasedAt: peopleProtectedRelease.releasedAt,
  }).from(peopleProtectedRelease)
    .where(and(
      eq(peopleProtectedRelease.organizationId, ctx.organization.id),
      sql`${peopleProtectedRelease.members} @> ${JSON.stringify([personId])}::jsonb`,
    ))
    .orderBy(asc(peopleProtectedRelease.referenceOn), asc(peopleProtectedRelease.period));
  return rows;
}
