/**
 * How the Population Spine is derived from the relationship's own records, now or as known at an
 * instant, and how the stored spine is rebuilt.
 *
 * - `deriveSpine(ctx, { relationshipIds, asKnownAt })` reads, in one query per table, the believed
 *   rows of the five Timelines the spine carries (status, contract terms, work setting, assignment,
 *   Cost Allocation) and the applied terminations, as believed now or at the instant asked, and
 *   builds each relationship's intervals with `domain/spine.ts`. The traits come from the Worker
 *   Category the pack serving the Legal Entity declares on each row's first day; the Separation
 *   Class from the pack's `people.separationClass` port, else the termination's Modality.
 * - `rebuildSpine(ctx, { relationshipIds })` writes the current derivation over the stored rows of
 *   those relationships, in the caller's transaction, and raises the spine's data version when
 *   anything changed. The rows of a Person who objected to workforce statistics are not kept.
 */
import { and, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { bumpDataVersion } from '../../../kernel/analytics';
import { capability, portFor } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { AnyTimelineTable } from '../../../kernel/timeline';
import type { TerminationFacts } from '../relationships/core/domain/movement-types';
import { type RelationshipKind, resolveTraits } from '../relationships/core/domain/traits';
import { peopleContractTerms, peopleMovement, peopleRelationship, peopleRelationshipStatus } from '../relationships/core/schema';
import { categoriesOf, relationshipPortFor } from '../relationships/core/serving';
import { type AllocationShare, peopleAssignment, peopleCostAllocation, peopleWorkSetting } from '../relationships/placement/schema';
import {
  type AllocationInterval, type Dated, type SeparationClass, type SpineFacts, type SpineInterval, type TermsValue, buildAllocations, buildSpine, separationClassOf,
} from './domain/spine';
import { SPINE_CODE } from './keys';
import { peopleSeparationClassPort } from './ports';
import { peopleSpine, peopleSpineAllocation } from './schema';
import { statisticsCounted } from './statistics';

/** One relationship's spine, as derived. */
export interface DerivedSpine {
  readonly relationshipId: Id;
  /** Half-open intervals; the last one of an ended relationship carries its Separation Class. */
  readonly intervals: readonly (SpineInterval & { readonly separationClass: SeparationClass | null })[];
  readonly allocations: readonly AllocationInterval[];
}

/** The rows believed now, or at `asKnownAt`. */
function believed(table: AnyTimelineTable, asKnownAt: Instant | null) {
  if (asKnownAt === null) return isNull(table.supersededAt);
  return and(lte(table.recordedAt, asKnownAt), or(isNull(table.supersededAt), gt(table.supersededAt, asKnownAt)));
}

function scoped(ctx: OperationContext, table: AnyTimelineTable, ids: readonly Id[], asKnownAt: Instant | null) {
  return and(eq(table.organizationId, ctx.organization.id), inArray(table.subjectId, [...ids]), believed(table, asKnownAt));
}

function group<T extends { readonly subjectId: Id }>(rows: readonly T[]): Map<Id, T[]> {
  const out = new Map<Id, T[]>();
  for (const row of rows) out.set(row.subjectId, [...(out.get(row.subjectId) ?? []), row]);
  return out;
}

const dated = <V>(row: { readonly validFrom: LocalDate; readonly validTo: LocalDate | null }, value: V): Dated<V> => ({ from: row.validFrom, to: row.validTo, value });

/** The traits of a kind narrowed by a category the serving pack declares on a date; the kind's default category when the code is none of them. */
function traitsOf(country: string, kind: RelationshipKind, code: string | null, on: LocalDate) {
  const offered = categoriesOf(relationshipPortFor(country, on).port, kind, on);
  const category = (code === null ? undefined : offered.find(item => item.code === code)) ?? offered[0];
  return resolveTraits(kind, category?.narrows ?? {});
}

/** The pack's class of a termination's official motive, or `null` when the pack maps none. */
function packClassOf(country: string, input: { reasonCode: string | null; lastDay: LocalDate }): SeparationClass | null {
  if (capability({ country }, peopleSeparationClassPort, input.lastDay).level === 'unsupported') return null;
  return portFor({ country }, peopleSeparationClassPort, input.lastDay).classify(input)?.separationClass ?? null;
}

/** The spine of each relationship asked, derived from its records as believed now or at `asKnownAt`. */
export async function deriveSpine(ctx: OperationContext, input: { relationshipIds: readonly Id[]; asKnownAt: Instant | null }): Promise<Map<Id, DerivedSpine>> {
  const ids = [...new Set(input.relationshipIds)];
  const out = new Map<Id, DerivedSpine>();
  if (ids.length === 0) return out;
  const { asKnownAt } = input;
  const relationships = await ctx.tx.select({ id: peopleRelationship.id, legalEntityId: peopleRelationship.legalEntityId, kind: peopleRelationship.kind })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids)));
  const status = group(await ctx.tx.select().from(peopleRelationshipStatus).where(scoped(ctx, peopleRelationshipStatus, ids, asKnownAt)));
  const terms = group(await ctx.tx.select().from(peopleContractTerms).where(scoped(ctx, peopleContractTerms, ids, asKnownAt)));
  const settings = group(await ctx.tx.select().from(peopleWorkSetting).where(scoped(ctx, peopleWorkSetting, ids, asKnownAt)));
  const assignments = group(await ctx.tx.select().from(peopleAssignment).where(scoped(ctx, peopleAssignment, ids, asKnownAt)));
  const allocations = group(await ctx.tx.select().from(peopleCostAllocation).where(scoped(ctx, peopleCostAllocation, ids, asKnownAt)));
  const terminations = await ctx.tx.select({
    relationshipId: peopleMovement.relationshipId,
    effectiveDate: peopleMovement.effectiveDate,
    reasonCode: peopleMovement.reasonCode,
    termination: peopleMovement.termination,
    appliedAt: peopleMovement.appliedAt,
  })
    .from(peopleMovement)
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      inArray(peopleMovement.relationshipId, ids),
      eq(peopleMovement.type, 'termination'),
      inArray(peopleMovement.state, asKnownAt === null ? ['applied'] : ['applied', 'cancelled']),
      ...(asKnownAt === null ? [] : [lte(peopleMovement.appliedAt, asKnownAt)]),
    ));

  const countries = new Map<Id, string>();
  for (const relationship of relationships) {
    if (!countries.has(relationship.legalEntityId)) countries.set(relationship.legalEntityId, (await getLegalEntity(ctx, { id: relationship.legalEntityId })).country);
    const country = countries.get(relationship.legalEntityId)!;
    const statusRows = [...(status.get(relationship.id) ?? [])].sort((a, b) => LocalDate.compare(a.validFrom, b.validFrom));
    const facts: SpineFacts = {
      status: statusRows.map(row => dated(row, row.status)),
      terms: (terms.get(relationship.id) ?? []).map(row => dated<TermsValue>(row, {
        workerCategory: row.workerCategory,
        contractType: row.contractType,
        fullTimeEquivalent: row.fullTimeEquivalent,
        ...pick(traitsOf(country, relationship.kind, row.workerCategory, row.validFrom)),
      })),
      workSetting: (settings.get(relationship.id) ?? []).map(row => dated(row, { establishmentId: row.establishmentId, workLocationId: row.workLocationId, arrangement: row.arrangement })),
      assignment: (assignments.get(relationship.id) ?? []).map(row => dated(row, { unitId: row.unitId, jobId: row.jobId, functionJobId: row.functionJobId, positionId: row.positionId })),
      allocation: (allocations.get(relationship.id) ?? []).map(row => dated(row, row.shares.map((share: AllocationShare) => ({ costCentreId: share.costCentreId, share: share.share })))),
    };
    const first = statusRows[0]?.validFrom ?? null;
    const unknown = first === null ? resolveTraits(relationship.kind) : traitsOf(country, relationship.kind, null, first);
    const intervals = buildSpine(facts, pick(unknown));

    // The last day worked: the day before the final `ended` row; an `ended` row is never the last of an active relationship.
    const last = statusRows.at(-1);
    const lastDay = last && last.status === 'ended' ? LocalDate.addDays(last.validFrom, -1) : null;
    let separation: SeparationClass | null = null;
    if (lastDay !== null) {
      const ended = LocalDate.addDays(lastDay, 1);
      const termination = terminations
        .filter(item => item.relationshipId === relationship.id && item.effectiveDate === ended)
        .sort((a, b) => ((a.appliedAt ?? '') < (b.appliedAt ?? '') ? 1 : -1))[0];
      const ending = (termination?.termination ?? null) as TerminationFacts | null;
      const reasonCode = termination?.reasonCode ?? last?.reason ?? null;
      separation = separationClassOf({ packClass: packClassOf(country, { reasonCode, lastDay }), modality: ending?.modality ?? null, initiator: ending?.initiator ?? null });
    }
    out.set(relationship.id, {
      relationshipId: relationship.id,
      intervals: intervals.map((interval, index) => ({
        ...interval,
        separationClass: lastDay !== null && index === intervals.length - 1 && interval.to === LocalDate.addDays(lastDay, 1) ? separation : null,
      })),
      allocations: buildAllocations(facts),
    });
  }
  return out;
}

const pick = (traits: { readonly countsAsHeadcount: boolean; readonly tracksTime: boolean }) => ({ countsAsHeadcount: traits.countsAsHeadcount, tracksTime: traits.tracksTime });

const SPINE_FIELDS = [
  'validFrom', 'validTo', 'establishmentId', 'workLocationId', 'unitId', 'jobId', 'functionJobId', 'positionId', 'workerCategory', 'contractType', 'arrangement',
  'fullTimeEquivalent', 'countsAsHeadcount', 'tracksTime', 'separationClass',
] as const;
const ALLOCATION_FIELDS = ['validFrom', 'validTo', 'costCentreId', 'share'] as const;

const keyOf = <F extends string>(fields: readonly F[], row: { readonly [K in F]: unknown }) => JSON.stringify(fields.map(field => row[field] ?? null));

/** Whether two sets of rows hold the same values, in any order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/**
 * Rebuilds the stored spine and Cost Allocation projection of some relationships from their current
 * records, in the caller's transaction. Writes nothing and keeps the data version when nothing
 * changed. Records no audit event: it follows the audited write that changed the records.
 */
export async function rebuildSpine(ctx: CommandContext, input: { relationshipIds: readonly Id[] }): Promise<void> {
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0) return;
  const org = ctx.organization.id;
  const counted = await statisticsCounted(ctx, ids);
  const derived = await deriveSpine(ctx, { relationshipIds: ids, asKnownAt: null });
  const storedSpine = await ctx.tx.select().from(peopleSpine).where(and(eq(peopleSpine.organizationId, org), inArray(peopleSpine.relationshipId, ids)));
  const storedAllocations = await ctx.tx.select().from(peopleSpineAllocation).where(and(eq(peopleSpineAllocation.organizationId, org), inArray(peopleSpineAllocation.relationshipId, ids)));
  let changed = false;
  for (const id of ids) {
    const spine = counted.has(id) ? derived.get(id) ?? null : null;
    const rows = (spine?.intervals ?? []).map(interval => ({
      relationshipId: id,
      validFrom: interval.from,
      validTo: interval.to,
      establishmentId: interval.establishmentId as Id | null,
      workLocationId: interval.workLocationId as Id | null,
      unitId: interval.unitId as Id | null,
      jobId: interval.jobId as Id | null,
      functionJobId: interval.functionJobId as Id | null,
      positionId: interval.positionId as Id | null,
      workerCategory: interval.workerCategory,
      contractType: interval.contractType,
      arrangement: interval.arrangement,
      fullTimeEquivalent: interval.fullTimeEquivalent,
      countsAsHeadcount: interval.countsAsHeadcount,
      tracksTime: interval.tracksTime,
      separationClass: interval.separationClass,
    }));
    const shares = (spine?.allocations ?? []).map(item => ({ relationshipId: id, validFrom: item.from, validTo: item.to, costCentreId: item.costCentreId as Id, share: item.share }));
    const oldSpine = storedSpine.filter(row => row.relationshipId === id);
    const oldShares = storedAllocations.filter(row => row.relationshipId === id);
    const sameSpine = sameKeys(oldSpine.map(row => keyOf(SPINE_FIELDS, row)), rows.map(row => keyOf(SPINE_FIELDS, row)));
    if (sameSpine && sameKeys(oldShares.map(row => keyOf(ALLOCATION_FIELDS, row)), shares.map(row => keyOf(ALLOCATION_FIELDS, row)))) continue;
    changed = true;
    await ctx.tx.delete(peopleSpine).where(and(eq(peopleSpine.organizationId, org), eq(peopleSpine.relationshipId, id)));
    await ctx.tx.delete(peopleSpineAllocation).where(and(eq(peopleSpineAllocation.organizationId, org), eq(peopleSpineAllocation.relationshipId, id)));
    if (rows.length > 0) await ctx.tx.insert(peopleSpine).values(rows.map(row => ({ ...row, id: newId(), organizationId: org })));
    if (shares.length > 0) await ctx.tx.insert(peopleSpineAllocation).values(shares.map(row => ({ ...row, id: newId(), organizationId: org })));
  }
  if (changed) await bumpDataVersion(ctx, { sources: [SPINE_CODE] });
}

/**
 * Deletes the stored spine of some relationships (an objection, a disposal); raises the data
 * version when it held any. Called by privacy handlers, which run inside the privacy module's
 * command.
 */
export async function deleteSpine(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<void> {
  if (relationshipIds.length === 0) return;
  const org = ctx.organization.id;
  const removed = await ctx.tx.delete(peopleSpine).where(and(eq(peopleSpine.organizationId, org), inArray(peopleSpine.relationshipId, [...relationshipIds]))).returning({ id: peopleSpine.id });
  const shares = await ctx.tx.delete(peopleSpineAllocation).where(and(eq(peopleSpineAllocation.organizationId, org), inArray(peopleSpineAllocation.relationshipId, [...relationshipIds]))).returning({ id: peopleSpineAllocation.id });
  if (removed.length + shares.length > 0) await bumpDataVersion(ctx as CommandContext, { sources: [SPINE_CODE] });
}
