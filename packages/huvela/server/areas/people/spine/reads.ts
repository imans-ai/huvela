/**
 * Reads of the Population Spine (ADR 0162):
 *
 * - `spine(ctx, { asOf | period, asKnownAt?, scope?, relationshipIds })`: the spine rows of some
 *   relationships meeting a date or a period, in the shape a Fact Source or Dimension Source of
 *   `people` reads (the engine gives them the viewer's population as relationship ids). Now, from
 *   the stored rows; as known at an instant, derived from the Timelines as they were believed then.
 * - `allocations(ctx, { … })`: the Cost Allocation projection over the same relationships.
 * - `populationSpine`: the registration `people` makes once with the `analytics` kernel, whose
 *   `rows` takes the viewer's population as an SQL predicate over `people_relationship`.
 *
 * Every read keeps only confirmed relationships and Persons who did not object; a retained-
 * restricted record's rows carry `restricted` (they count only in open-tier Metrics) and are left
 * out altogether while the Organization has switched the workforce-statistics activity off. Each
 * row carries the units above its unit on its dates, the relationship's start and, on the last
 * interval of an ended relationship, how it ended (a chain is not an exit).
 */
import { type SQL, and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { unitTree } from '../../org';
import type { Period, SpineRegistration, SpineRow, StandardScope } from '../../../kernel/analytics';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { historyCompleteSince } from '../../../kernel/import';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { RelationshipKind } from '../relationships/core/domain/traits';
import { relationshipKind, relationshipToday } from '../relationships/core/kinds';
import { type SuccessionKind, peopleRelationship } from '../relationships/core/schema';
import { deriveSpine } from './derive';
import { type Ending, type SeparationClass, type TreeOn, closedThroughOn, endingOf, withAncestry } from './domain/spine';
import { HISTORY_TRUNCATED, SPINE_CODE } from './keys';
import { peopleSpine, peopleSpineAllocation } from './schema';
import { currentSpineSettings } from './settings';
import { countedWhere, restrictedRecord } from './statistics';

/** One row of the Population Spine as `people`'s sources read it: the engine's row and the coordinates it has no slot for. */
export interface PopulationSpineRow extends SpineRow {
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly positionId: Id | null;
  /** The contract terms' full-time equivalent, exact decimal text; `null` when unknown. */
  readonly fullTimeEquivalent: string | null;
  /** The relationship's first day. */
  readonly relationshipStart: LocalDate;
  /** On the last interval of an ended relationship: its last day and whether it was an exit. */
  readonly ending: Ending | null;
}

export interface AllocationRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  /** The last day, included; `null` while it runs. */
  readonly to: LocalDate | null;
  readonly costCentreId: Id;
  /** Exact decimal between 0 and 1, as text. */
  readonly share: string;
  readonly restricted: boolean;
}

export interface SpineInput {
  /** The rows holding on this day; or give `period`. */
  readonly asOf?: LocalDate;
  /** The rows meeting this period. */
  readonly period?: Period;
  /** What was believed at this instant; now when absent. */
  readonly asKnownAt?: Instant | null;
  /** Only rows inside a Standard Scope on their dates. */
  readonly scope?: StandardScope;
  /** The relationships read: the population the caller already decided. */
  readonly relationshipIds: readonly Id[];
}

interface Population {
  readonly where: SQL | null;
  readonly relationshipIds: readonly Id[] | null;
}

interface Base {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly restricted: boolean;
}

interface RawRow extends Base {
  readonly kind: RelationshipKind;
  readonly successionKind: SuccessionKind | null;
  readonly relationshipStart: LocalDate;
  readonly establishmentId: Id | null;
  readonly workLocationId: Id | null;
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly positionId: Id | null;
  readonly workerCategory: string | null;
  readonly contractType: string | null;
  readonly arrangement: string | null;
  readonly fullTimeEquivalent: string | null;
  readonly countsAsHeadcount: boolean | null;
  readonly tracksTime: boolean | null;
  readonly separationClass: SeparationClass | null;
}

const periodOf = (input: { asOf?: LocalDate; period?: Period }): Period => {
  if (input.period) return input.period;
  if (input.asOf) return { from: input.asOf, to: input.asOf };
  throw new TypeError('A spine read names a day (asOf) or a period');
};

/** The half-open end as the last day, included. */
const lastDayOf = (to: LocalDate | null) => (to === null ? null : LocalDate.addDays(to, -1));

const meets = (row: { from: LocalDate; to: LocalDate | null }, period: Period) => row.from <= period.to && (row.to === null || row.to >= period.from);

const flag = (value: boolean | null) => (value === null ? null : String(value));

/** What every spine row of a relationship carries from the relationship itself. */
interface RelationshipFacts {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly successionKind: SuccessionKind | null;
  readonly startDate: LocalDate;
  readonly restricted: boolean;
}

/** The relationships of the population that the spine may count, with what every row of theirs carries. */
async function relationshipsOf(ctx: OperationContext, population: Population, restrictedOut: boolean): Promise<RelationshipFacts[]> {
  if (population.relationshipIds !== null && population.relationshipIds.length === 0) return [];
  const restricted = restrictedRecord(ctx);
  const rows = await ctx.tx.select({
    id: peopleRelationship.id,
    personId: peopleRelationship.personId,
    legalEntityId: peopleRelationship.legalEntityId,
    kind: peopleRelationship.kind,
    successionKind: peopleRelationship.successionKind,
    startDate: peopleRelationship.startDate,
    restricted,
  })
    .from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.recordState, 'confirmed'),
      countedWhere(ctx),
      ...(population.relationshipIds === null ? [] : [inArray(peopleRelationship.id, [...population.relationshipIds])]),
      ...(population.where ? [population.where] : []),
      ...(restrictedOut ? [sql`not (${restricted})`] : []),
    ));
  return rows.map(row => ({ ...row, restricted: Boolean(row.restricted) }));
}

/** The raw rows meeting a period: stored ones now, derived ones as known at an instant. */
async function rawRows(ctx: OperationContext, population: Population, period: Period, asKnownAt: Instant | null, restrictedOut: boolean): Promise<RawRow[]> {
  const relationships = await relationshipsOf(ctx, population, restrictedOut);
  if (relationships.length === 0) return [];
  const byId = new Map(relationships.map(row => [row.id, row]));
  const ids = [...byId.keys()];
  const out: RawRow[] = [];
  const push = (id: Id, row: Omit<RawRow, keyof Base | 'kind' | 'successionKind' | 'relationshipStart'> & { from: LocalDate; to: LocalDate | null }) => {
    const relationship = byId.get(id)!;
    out.push({
      ...row,
      relationshipId: id,
      personId: relationship.personId,
      legalEntityId: relationship.legalEntityId,
      restricted: relationship.restricted,
      kind: relationship.kind,
      successionKind: relationship.successionKind,
      relationshipStart: relationship.startDate,
    });
  };
  if (asKnownAt === null) {
    const rows = await ctx.tx.select().from(peopleSpine).where(and(
      eq(peopleSpine.organizationId, ctx.organization.id),
      inArray(peopleSpine.relationshipId, ids),
      lte(peopleSpine.validFrom, period.to),
      or(isNull(peopleSpine.validTo), gt(peopleSpine.validTo, period.from)),
    ));
    for (const row of rows) push(row.relationshipId, { ...row, from: row.validFrom, to: lastDayOf(row.validTo) });
  }
  else {
    for (const [id, derived] of await deriveSpine(ctx, { relationshipIds: ids, asKnownAt })) {
      for (const interval of derived.intervals) {
        const row = { ...interval, from: interval.from, to: lastDayOf(interval.to) };
        if (meets(row, period)) {
          push(id, {
            ...row,
            establishmentId: interval.establishmentId as Id | null,
            workLocationId: interval.workLocationId as Id | null,
            unitId: interval.unitId as Id | null,
            jobId: interval.jobId as Id | null,
            positionId: interval.positionId as Id | null,
          });
        }
      }
    }
  }
  return out.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || LocalDate.compare(a.from, b.from));
}

/** The unit tree on the period's first day and on every later day of it where the tree changes. */
async function treesFor(ctx: OperationContext, period: Period): Promise<TreeOn[]> {
  const first = await unitTree(ctx, { on: period.from });
  const parentsOf = (tree: typeof first): TreeOn => ({ on: tree.on, parents: new Map(tree.units.map(unit => [unit.id as string, unit.parentId as string | null])) });
  const trees = [parentsOf(first)];
  for (const change of first.changes) {
    if (change.on > period.from && change.on <= period.to) trees.push(parentsOf(await unitTree(ctx, { on: change.on })));
  }
  return trees;
}

function inScope(scope: StandardScope | undefined, row: { legalEntityId: string; establishmentId: string | null; units: readonly string[] }): boolean {
  if (!scope) return true;
  switch (scope.kind) {
    case 'organization':
      return true;
    case 'legal_entity':
      return row.legalEntityId === scope.id;
    case 'establishment':
      return row.establishmentId === scope.id;
    case 'unit':
      return row.units.includes(scope.id);
  }
}

/** The rows of the spine for a population, with ancestry, values and endings. */
async function spineRows(ctx: OperationContext, population: Population, input: { period: Period; asKnownAt: Instant | null; scope?: StandardScope }): Promise<PopulationSpineRow[]> {
  const settings = await currentSpineSettings(ctx);
  const raw = await rawRows(ctx, population, input.period, input.asKnownAt, !settings.workforceStatistics);
  if (raw.length === 0) return [];
  const ids = [...new Set(raw.map(row => row.relationshipId))];
  const successors = await ctx.tx.select({ predecessor: peopleRelationship.predecessorRelationshipId, kind: peopleRelationship.successionKind })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.recordState, 'confirmed'), inArray(peopleRelationship.predecessorRelationshipId, ids)));
  const lastOf = new Map<Id, RawRow>();
  for (const row of raw) {
    const known = lastOf.get(row.relationshipId);
    if (!known || known.from < row.from) lastOf.set(row.relationshipId, row);
  }
  const trees = raw.some(row => row.unitId !== null) ? await treesFor(ctx, input.period) : [];
  return withAncestry(raw, trees)
    .filter(row => inScope(input.scope, row))
    .map((row): PopulationSpineRow => {
      const last = lastOf.get(row.relationshipId);
      const ending = last && last.to !== null && last.to === row.to && last.separationClass !== null
        ? endingOf({ lastDay: last.to, successorKinds: successors.filter(item => item.predecessor === row.relationshipId).map(item => item.kind), separationClass: last.separationClass })
        : null;
      return {
        relationshipId: row.relationshipId,
        personId: row.personId,
        legalEntityId: row.legalEntityId,
        establishmentId: row.establishmentId,
        units: row.units,
        from: row.from,
        to: row.to,
        restricted: row.restricted,
        values: {
          kind: row.kind,
          worker_category: row.workerCategory,
          contract_type: row.contractType,
          arrangement: row.arrangement,
          counts_as_headcount: flag(row.countsAsHeadcount),
          tracks_time: flag(row.tracksTime),
          succession_kind: row.successionKind,
          job: row.jobId,
          work_location: row.workLocationId,
        },
        unitId: row.unitId,
        jobId: row.jobId,
        positionId: row.positionId,
        fullTimeEquivalent: row.fullTimeEquivalent,
        relationshipStart: row.relationshipStart,
        ending,
      };
    });
}

/**
 * The spine rows of some relationships meeting a day or a period, now or as known at an instant,
 * optionally inside a Standard Scope. For the Fact and Dimension Sources `people` registers: it
 * applies no access of its own, the engine having limited the relationships to the viewer's
 * population.
 */
export const spine = defineQuery('people.spine', async (ctx, input: SpineInput): Promise<PopulationSpineRow[]> =>
  spineRows(ctx, { where: null, relationshipIds: input.relationshipIds }, { period: periodOf(input), asKnownAt: input.asKnownAt ?? null, scope: input.scope }),
);

/** The Cost Allocation projection of some relationships meeting a day or a period (now: the stored projection). */
export const allocations = defineQuery('people.spineAllocations', async (ctx, input: Omit<SpineInput, 'scope'>): Promise<AllocationRow[]> => {
  const period = periodOf(input);
  const settings = await currentSpineSettings(ctx);
  const relationships = await relationshipsOf(ctx, { where: null, relationshipIds: input.relationshipIds }, !settings.workforceStatistics);
  if (relationships.length === 0) return [];
  const byId = new Map(relationships.map(row => [row.id, row]));
  const asKnownAt = input.asKnownAt ?? null;
  const rows: { relationshipId: Id; from: LocalDate; to: LocalDate | null; costCentreId: Id; share: string }[] = [];
  if (asKnownAt === null) {
    const stored = await ctx.tx.select().from(peopleSpineAllocation).where(and(
      eq(peopleSpineAllocation.organizationId, ctx.organization.id),
      inArray(peopleSpineAllocation.relationshipId, [...byId.keys()]),
      lte(peopleSpineAllocation.validFrom, period.to),
      or(isNull(peopleSpineAllocation.validTo), gt(peopleSpineAllocation.validTo, period.from)),
    ));
    for (const row of stored) rows.push({ relationshipId: row.relationshipId, from: row.validFrom, to: lastDayOf(row.validTo), costCentreId: row.costCentreId, share: row.share });
  }
  else {
    for (const [id, derived] of await deriveSpine(ctx, { relationshipIds: [...byId.keys()], asKnownAt })) {
      for (const item of derived.allocations) {
        const row = { relationshipId: id, from: item.from, to: lastDayOf(item.to), costCentreId: item.costCentreId as Id, share: item.share };
        if (meets(row, period)) rows.push(row);
      }
    }
  }
  return rows.map((row) => {
    const relationship = byId.get(row.relationshipId)!;
    return { ...row, personId: relationship.personId, legalEntityId: relationship.legalEntityId, restricted: relationship.restricted };
  }).sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || LocalDate.compare(a.from, b.from) || a.costCentreId.localeCompare(b.costCentreId));
});

/** Where the spine's history is complete for a scope: from the last Opening State that loaded one of its Legal Entities. */
async function coverageOf(ctx: OperationContext, scope: StandardScope) {
  const settings = await currentSpineSettings(ctx);
  const completeSince = await historyCompleteSince(ctx, { legalEntityIds: scope.kind === 'legal_entity' ? [scope.id as Id] : null });
  return { completeSince, notes: settings.workforceStatistics ? [] : [HISTORY_TRUNCATED] };
}

/** The registration of the Population Spine with the `analytics` kernel, made once from composition. */
export const populationSpine = {
  code: SPINE_CODE,
  version: 1,
  subject: { person: peopleRelationship.personId, relationship: peopleRelationship.id, legalEntity: peopleRelationship.legalEntityId },
  subjectKind: relationshipKind,
  dataClass: 'employment',
  dimensions: {
    kind: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.kind' },
    worker_category: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.worker_category' },
    contract_type: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.contract_type' },
    arrangement: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.arrangement' },
    counts_as_headcount: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.counts_as_headcount' },
    tracks_time: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.tracks_time' },
    succession_kind: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.succession_kind' },
    job: { dataClass: 'directory', labelKey: 'huvela.people.spine.dimensions.job' },
    work_location: { dataClass: 'employment', labelKey: 'huvela.people.spine.dimensions.work_location' },
  },
  supportsAsKnownAt: true,
  async closedThrough(ctx) {
    return closedThroughOn(relationshipToday(ctx), (await currentSpineSettings(ctx)).graceDays);
  },
  coverage: (ctx, scope) => coverageOf(ctx, scope),
  rows: (ctx, input) => spineRows(ctx, { where: input.where, relationshipIds: null }, { period: input.period, asKnownAt: input.asKnownAt }),
} satisfies SpineRegistration;
