import { and, desc, eq, lte, sql } from 'drizzle-orm';
import { covers, readAggregate } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, packFor, portFor } from '../../../kernel/country';
import { type CandidateCell, cellKey, decideTable } from '../../../kernel/disclosure';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { definePeriodOwner } from '../../../kernel/periods';
import { Money, Rate, Ratio, roundingPolicy } from '../../../kernel/quantities';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import { type Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { allocations, populationSpine, spine } from '../../people';
import { resolveStructure } from '../../org';
import { type BasePaySegment, payFacts, readCompensationSettings } from '../structures';
import { CONFIGURE, COST_VIEW, invalid, requireScope } from './access';
import { assumptionTimeline } from './assumptions';
import { type Axis, activeOn, allocate, monthEnd, monthOf } from './domain/cost';
import { costSnapshotTaken, costSources, employerCostPort } from './ports';
import { type CostBasis, type CostFact, compensationCostSnapshot } from './schema';

export const costSnapshotKind = defineSubjectKind('compensation_cost_snapshot');
export const costPeriods = definePeriodOwner({ owner: 'compensation', reopenPermission: CONFIGURE });

export interface PeopleCostInput {
  readonly population?: { readonly legalEntityId: Id };
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
  readonly basis: CostBasis;
  readonly groupBy: Axis | 'relationship' | 'organization';
  readonly asKnownAt?: Instant;
  readonly includeAccruedLeave?: boolean;
  readonly disclosure?: { readonly minimum?: number };
}

const precision = roundingPolicy({ point: 'cost_fact', scale: 18, mode: 'half_even' });
export function costAmount(amount: Money): string {
  return amount.round(roundingPolicy({ point: 'cost_total', scale: amount.currency.exponent, mode: 'half_even' })).toDecimalString();
}

function periodOf(input: PeopleCostInput['period']) {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  if (from > to || LocalDate.daysBetween(from, to) > 370) invalid('period');
  return { from, to };
}

async function compute(ctx: OperationContext, input: PeopleCostInput, where: ReturnType<typeof sql>, selected?: ReadonlySet<Id>): Promise<CostFact[]> {
  const period = periodOf(input.period);
  const legalEntityId = input.population?.legalEntityId;
  const rows = await populationSpine.rows(ctx, { where, period, asKnownAt: input.asKnownAt ?? null });
  const relationshipIds = [...new Set(rows.filter(row => !row.restricted && (!legalEntityId || row.legalEntityId === legalEntityId)
    && (!selected || selected.has(row.relationshipId))).map(row => row.relationshipId))];
  if (!relationshipIds.length) return [];
  const spineInput = { relationshipIds, period, asKnownAt: input.asKnownAt ?? null };
  const population = (await spine(ctx, spineInput)).filter(row => !row.restricted && (!legalEntityId || row.legalEntityId === legalEntityId));
  const shares = await allocations(ctx, spineInput);
  const pay = payFacts();
  const base = input.basis === 'contractual' && pay.status === 'supported'
    ? await pay.port.basePay(ctx, { relationshipIds, ...period, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) })
    : new Map<Id, readonly BasePaySegment[]>();
  const sources = costSources();
  const extraInput = { relationshipIds, ...period, asKnownAt: input.asKnownAt ?? null };
  const extras = input.basis === 'actual' ? await sources.payrollActuals?.(ctx, extraInput) ?? [] : await sources.contractualExtras?.(ctx, extraInput) ?? [];
  const leave = input.basis === 'contractual' && input.includeAccruedLeave ? await sources.leaveFacts?.(ctx, { relationshipIds, on: period.to }) ?? [] : [];
  const entities = new Map(await Promise.all([...new Set(population.map(row => row.legalEntityId))].map(async id => [id, await getLegalEntity(ctx, { id })] as const)));
  const current = new Map<string, Promise<Awaited<ReturnType<typeof assumptionTimeline.at>>>>();
  const employer = new Map<string, ReturnType<NonNullable<typeof sources.employerFacts>>>();
  const output: CostFact[] = [];
  for (const row of population) {
    const entity = entities.get(row.legalEntityId)!;
    const pack = packFor(entity);
    const through = LocalDate.min(period.to, row.to ?? period.to);
    for (let day = LocalDate.max(period.from, row.from); day <= through; day = LocalDate.addDays(day, 1)) {
      const allocationsOn = allocate(shares.filter(item => item.relationshipId === row.relationshipId && activeOn(item, day)).map(item => ({ key: item.costCentreId, share: item.share })));
      const emit = (component: string, amount: Money | null, status: CostFact['status'], pins: readonly string[], currency: string | null = null, fte: string | null = null) => {
        for (const { key, share } of allocationsOn) output.push({
          relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId,
          unitId: row.unitId, costCentreId: key, day, currency: amount?.currency.code ?? currency,
          component, amount: amount?.times(share).round(precision).toDecimalString() ?? null,
          status, pins, fte: fte === null ? null : Rate.parse(fte).times(share).toDecimalString(),
        });
      };
      const dated = [...extras, ...leave].filter(item => item.relationshipId === row.relationshipId && activeOn(item, day));
      for (const fact of dated) {
        const value = Money.parse(fact.amount, fact.currency).times(Ratio.of(1, LocalDate.daysBetween(fact.from, fact.to) + 1));
        emit(fact.component, value, input.basis === 'actual' ? 'actual' : 'estimated', [fact.pin]);
      }
      if (day === monthEnd(day)) emit('fte', null, row.fullTimeEquivalent === null ? 'unavailable' : 'estimated', [], null, row.values.counts_as_headcount === 'true' ? row.fullTimeEquivalent : null);
      if (input.basis === 'actual') {
        if (!dated.length) emit('actual', null, 'unavailable', []);
        continue;
      }
      const segment = base.get(row.relationshipId)?.find((item: { from: LocalDate; to: LocalDate | null }) => activeOn(item, day));
      if (!segment || !segment.currency) {
        emit('base_pay', null, 'unavailable', []);
        continue;
      }
      const denominator = LocalDate.daysBetween(monthOf(day), monthEnd(day)) + 1;
      const pins = [`${pack.code}@${pack.release}`, ...(segment.movementId ? [String(segment.movementId)] : [])];
      let monthly = Money.parse(segment.amount, segment.currency);
      if (segment.basis === 'annual') monthly = monthly.times(Ratio.of(1, 12));
      if (segment.basis === 'hourly') {
        // The spine has no contractual hours or confirmed hourly divisor. Do not guess either.
        emit('base_pay', null, 'needs_review', pins, segment.currency);
        continue;
      }
      const fraction = Ratio.of(1, denominator);
      emit('base_pay', monthly.times(fraction), 'estimated', pins);
      if (capability(entity, employerCostPort, day).level === 'unsupported') {
        emit('employer_loading', null, 'needs_review', pins, segment.currency);
        continue;
      }
      const key = `${row.legalEntityId}:${day}`;
      const reading = current.get(key) ?? assumptionTimeline.at(ctx, { subjectId: row.legalEntityId, date: day, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
      current.set(key, reading);
      const assumption = await reading;
      if (assumption.state === 'known') pins.push(assumption.id);
      const tax = employer.get(key) ?? sources.employerFacts?.(ctx, { legalEntityId: row.legalEntityId, on: day, asKnownAt: input.asKnownAt ?? null });
      if (tax) employer.set(key, tax);
      const taxFacts = await tax;
      const components = portFor(entity, employerCostPort, day).employerCost({
        base: monthly, on: day, category: row.values.worker_category ?? null,
        assumption: assumption.state === 'known' ? assumption.value : null,
        entity: taxFacts?.entity ?? {}, establishment: row.establishmentId ? taxFacts?.establishments.get(row.establishmentId as Id) ?? {} : {},
      });
      for (const { component, amount } of components) emit(component, amount?.times(fraction) ?? null, amount === null ? 'needs_review' : 'estimated', [...pins, ...(taxFacts?.pins ?? [])], segment.currency);
    }
  }
  return output;
}

export interface PeopleCostCell {
  readonly legalEntityId: Id;
  readonly keyId: Id | null;
  readonly month: LocalDate;
  readonly day: LocalDate | null;
  readonly currency: string | null;
  readonly component: string;
  readonly amount: string | null;
  readonly fte: string | null;
  readonly status: CostFact['status'];
  readonly reason: string | null;
  readonly pins: readonly string[];
}

const familyKey = (fact: CostFact, month = monthOf(fact.day)) => JSON.stringify([fact.legalEntityId, month, fact.currency, fact.component]);
const fixedFor = (axis: Axis, keyId: Id | null) => ({ [axis]: keyId ?? 'unassigned' });

interface CostCandidate {
  readonly fixed: Record<string, string>;
  readonly amounts: Map<Id, Money | null>;
}

function candidatesOf(facts: readonly CostFact[]) {
  const families = new Map<string, Map<string, CostCandidate>>();
  for (const fact of facts) {
    const family = familyKey(fact);
    const groups = families.get(family) ?? new Map<string, CostCandidate>();
    families.set(family, groups);
    const amount = fact.amount !== null && fact.currency !== null ? Money.parse(fact.amount, fact.currency) : null;
    for (const fixed of [{}, fixedFor('unit', fact.unitId), fixedFor('cost_centre', fact.costCentreId)]) {
      const key = cellKey(fixed);
      const cell = groups.get(key) ?? { fixed, amounts: new Map<Id, Money | null>() };
      const previous = cell.amounts.get(fact.personId) ?? null;
      cell.amounts.set(fact.personId, previous && amount ? previous.plus(amount) : previous ?? amount);
      groups.set(key, cell);
    }
  }
  return families;
}

function decisionsOf(facts: readonly CostFact[], history: readonly CostFact[], family: number, caller: number | undefined) {
  const families = candidatesOf(facts);
  const past = candidatesOf(history);
  const previousFamilies = new Map<string, string>();
  for (const fact of facts) {
    const month = LocalDate.addMonths(monthOf(fact.day), -1);
    previousFamilies.set(familyKey(fact), familyKey(fact, month));
  }
  const minimum = { family, ...(caller === undefined ? {} : { caller }) };
  return new Map([...families].map(([family, groups]) => {
    const previousKey = previousFamilies.get(family);
    const previous = previousKey ? families.get(previousKey) ?? past.get(previousKey) : undefined;
    const membershipChange = { previous: Object.fromEntries([...(previous ?? [])].map(([key, cell]) => [key, [...cell.amounts.keys()]])) };
    const dominant = new Set<string>();
    const total = cellKey({});
    const cells = [...groups].map(([key, { fixed, amounts }]): CandidateCell => {
      const members = [...amounts.keys()];
      if ([...amounts.values()].some(amount => amount !== null)) {
        // Allocation can give the same person different amounts in different cells. Run the
        // kernel's dominance check per cell, then carry any primary hiding into the joint table.
        const contributions = Object.fromEntries([...amounts].map(([person, amount]) => [person, Number(amount?.toDecimalString() ?? '0')]));
        if (decideTable({ minimum, dimensions: [], cells: [{ key: total, fixed: {}, members }], dominance: { contributions } }).cells[total]?.reason === 'dominance') {
          dominant.add(key);
          return { key, fixed, members, minimum: members.length + 1 };
        }
      }
      return { key, fixed, members };
    });
    const { cells: decisions } = decideTable({
      minimum, dimensions: [{ code: 'unit' }, { code: 'cost_centre' }],
      views: [{ key: 'by_unit', groupBy: ['unit'] }, { key: 'by_centre', groupBy: ['cost_centre'] }],
      cells, membershipChange,
    });
    return [family, Object.fromEntries(Object.entries(decisions).map(([key, decision]) => [key, dominant.has(key) ? { decision: 'hidden' as const, reason: 'dominance' } : decision]))] as const;
  }));
}

function project(facts: readonly CostFact[], input: Pick<PeopleCostInput, 'groupBy' | 'disclosure'>, rowLevel: boolean, history: readonly CostFact[] = [], minimum = 5): PeopleCostCell[] {
  const series = new Map<string, { cell: PeopleCostCell; values: CostFact[] }>();
  for (const fact of facts) {
    const keyId = input.groupBy === 'relationship' ? fact.relationshipId : input.groupBy === 'unit' ? fact.unitId : input.groupBy === 'cost_centre' ? fact.costCentreId : null;
    const month = monthOf(fact.day);
    const day = input.groupBy === 'relationship' ? fact.day : null;
    const key = JSON.stringify([fact.legalEntityId, keyId, month, day, fact.currency, fact.component]);
    const group = series.get(key) ?? { cell: { legalEntityId: fact.legalEntityId, keyId, month, day, currency: fact.currency, component: fact.component, status: fact.status, amount: null, fte: null, reason: null, pins: [] }, values: [] };
    group.values.push(fact);
    series.set(key, group);
  }
  const decisions = rowLevel ? null : decisionsOf(facts, history, minimum, input.disclosure?.minimum);
  return [...series.values()].map(({ cell, values }) => {
    if (decisions) {
      const fixed = input.groupBy === 'unit' || input.groupBy === 'cost_centre' ? fixedFor(input.groupBy, cell.keyId) : {};
      const decision = decisions.get(familyKey(values[0]!))?.[cellKey(fixed)];
      if (decision?.decision !== 'shown') return { ...cell, status: 'unavailable', reason: decision?.reason ?? 'below_minimum' };
    }
    const status = values.some(row => row.status === 'needs_review') ? 'needs_review' : values.some(row => row.status === 'unavailable') ? 'unavailable' : cell.status;
    const fte = values.reduce<Rate | null>((sum, row) => row.fte === null ? sum : (sum ?? Rate.zero).plus(Rate.parse(row.fte)), null);
    const amount = cell.currency && values.every(row => row.amount !== null) ? costAmount(Money.sum(values.map(row => Money.parse(row.amount!, cell.currency!)), cell.currency)) : null;
    return { ...cell, amount, fte: fte?.toDecimalString() ?? null, status, pins: rowLevel ? [...new Set(values.flatMap(row => row.pins))].sort() : [] };
  });
}

const classesFor = (basis: CostBasis) => basis === 'actual' ? ['compensation', 'payroll_financial'] as const : ['compensation'] as const;
const scopeOf = (id?: Id) => ({ legalEntityIds: id ? [id] : null });

export const costEntities = defineQuery('compensation.costEntities', async (ctx, _input: Record<string, never>) => {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const visible = [];
  for (const { id, legalName } of entities) {
    if (await covers(ctx, { capability: COST_VIEW, classes: classesFor('contractual'), entitlement: COST_VIEW, scope: scopeOf(id) })) visible.push({ id, legalName });
  }
  return visible;
});

export const peopleCost = defineQuery('compensation.peopleCost', async (ctx, input: PeopleCostInput): Promise<PeopleCostCell[]> => {
  const result = await readAggregate(ctx, {
    capability: COST_VIEW, ...(input.groupBy === 'relationship' ? {} : { entitlement: COST_VIEW }),
    classes: classesFor(input.basis), scope: scopeOf(input.population?.legalEntityId), subject: populationSpine.subject, subjectKind: populationSpine.subjectKind,
    describe: { operation: 'compensation.peopleCost', basis: input.basis, groupBy: input.groupBy },
    query: async ({ where, basis }) => {
      const period = periodOf(input.period);
      if (basis === 'row_level') return project(await compute(ctx, input, where), input, true);
      if (period.from !== monthOf(period.from) || period.to !== monthEnd(period.to) || input.asKnownAt || input.includeAccruedLeave) invalid('period');
      const selected = input.population?.legalEntityId;
      const entities = selected ? [await getLegalEntity(ctx, { id: selected })] : await listLegalEntities(ctx, { includeInactive: true });
      if (entities.some(entity => period.to >= today(ctx.clock, entity.timeZone))) invalid('period');
      const prior = { from: LocalDate.addMonths(period.from, -1), to: LocalDate.addDays(period.from, -1) };
      const history = await compute(ctx, { ...input, period: prior }, where);
      return project(await compute(ctx, input, where), input, false, history, (await readCompensationSettings(ctx)).minimum);
    },
  });
  return result.value;
});

/** Screen projection: resolve labels only for groups returned by the authorized cost read. */
export const peopleCostScreen = defineQuery('compensation.peopleCostScreen', async (ctx, input: PeopleCostInput) => {
  const cells = await peopleCost(ctx, input);
  const labels = new Map<string, string | null>();
  for (const month of new Set(cells.map(cell => cell.month))) {
    const rows = cells.filter(cell => cell.month === month);
    if (input.groupBy === 'unit' || input.groupBy === 'cost_centre') {
      const ids = [...new Set(rows.flatMap(row => row.keyId ? [row.keyId] : []))];
      const structure = await resolveStructure(ctx, { on: monthEnd(month), ...(input.groupBy === 'unit' ? { unitIds: ids } : { costCentreIds: ids }) });
      const records = input.groupBy === 'unit' ? structure.units : structure.costCentres;
      for (const id of ids) labels.set(`${month}:${id}`, records[id]?.label ?? null);
    }
    else if (input.groupBy === 'organization') {
      for (const id of new Set(rows.map(row => row.legalEntityId))) labels.set(`${month}:${id}`, (await getLegalEntity(ctx, { id })).legalName);
    }
  }
  return cells.map(cell => ({ ...cell, groupName: labels.get(`${cell.month}:${input.groupBy === 'organization' ? cell.legalEntityId : cell.keyId}`) ?? null }));
});

const snapshots = compensationCostSnapshot;
const monthScope = (ctx: OperationContext, input: { legalEntityId: Id; month: LocalDate; basis: CostBasis }) => and(
  eq(snapshots.organizationId, ctx.organization.id), eq(snapshots.legalEntityId, input.legalEntityId), eq(snapshots.month, input.month), eq(snapshots.basis, input.basis),
);

/** Relationship-grain input for Analytics. Aggregate-only tiles use peopleCost, never this read. */
export async function analyticsCostFacts(ctx: OperationContext, input: {
  readonly period: PeopleCostInput['period'];
  readonly legalEntityId?: Id;
  readonly relationshipIds: readonly Id[];
  readonly basis: CostBasis;
  readonly source: 'live' | 'snapshot' | 'accrued';
}): Promise<readonly CostFact[]> {
  const { basis, legalEntityId, source } = input;
  const selected = new Set(input.relationshipIds);
  const period = periodOf(input.period);
  const { value } = await readAggregate(ctx, {
    capability: COST_VIEW, classes: classesFor(basis), scope: scopeOf(legalEntityId), subject: populationSpine.subject, subjectKind: populationSpine.subjectKind,
    describe: { operation: 'compensation.analyticsCostFacts', basis, source },
    query: async ({ where }) => {
      if (source !== 'snapshot') {
        if (source === 'live') return compute(ctx, { ...input, population: legalEntityId ? { legalEntityId } : undefined, groupBy: 'relationship' }, where, selected);
        const facts: CostFact[] = [];
        for (let month = monthOf(period.from); month <= period.to; month = LocalDate.addMonths(month, 1)) {
          const on = monthEnd(month);
          if (on > period.to) break;
          facts.push(...(await compute(ctx, { ...input, period: { from: on, to: on }, population: legalEntityId ? { legalEntityId } : undefined, groupBy: 'relationship', includeAccruedLeave: true }, where, selected))
            .filter(row => row.component === 'accrued_vacation'));
        }
        return facts;
      }
      const allowed = await populationSpine.rows(ctx, { where, period, asKnownAt: null });
      const permitted = new Map<Id, typeof allowed[number][]>();
      for (const row of allowed) {
        if (row.restricted || !selected.has(row.relationshipId)) continue;
        const intervals = permitted.get(row.relationshipId) ?? [];
        intervals.push(row);
        permitted.set(row.relationshipId, intervals);
      }
      const revisions = await ctx.tx.select().from(snapshots).where(and(
        eq(snapshots.organizationId, ctx.organization.id), eq(snapshots.basis, basis),
        lte(snapshots.month, period.to), sql`${snapshots.month} >= ${monthOf(period.from)}`,
        legalEntityId ? eq(snapshots.legalEntityId, legalEntityId) : undefined,
      )).orderBy(desc(snapshots.revision));
      const seen = new Set<string>();
      return revisions.flatMap((revision) => {
        const key = `${revision.legalEntityId}:${revision.month}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return revision.facts.filter(fact => fact.day >= period.from && fact.day <= period.to && permitted.get(fact.relationshipId)?.some(row => row.legalEntityId === fact.legalEntityId && activeOn(row, fact.day)));
      });
    },
  });
  return value;
}

export const takeSnapshot = defineCommand('compensation.takeSnapshot', async (ctx, input: { legalEntityId: Id; month: LocalDate; basis: CostBasis; reason?: string }) => {
  await requireScope(ctx, CONFIGURE, classesFor(input.basis), input.legalEntityId);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const month = monthOf(LocalDate.parse(input.month));
  const to = monthEnd(month);
  if (month !== input.month || to >= today(ctx.clock, TimeZone.utc)) invalid('month');
  const [previous] = await ctx.tx.select({ id: snapshots.id, revision: snapshots.revision }).from(snapshots).where(monthScope(ctx, input)).orderBy(desc(snapshots.revision)).limit(1);
  if (previous && !input.reason?.trim()) invalid('reason');
  // Freeze both parallel dimensions: unit totals can sum the split rows without changing shares.
  const facts = await compute(ctx, { population: { legalEntityId: input.legalEntityId }, period: { from: month, to }, basis: input.basis, groupBy: 'cost_centre' }, sql`true`);
  const revision = (previous?.revision ?? 0) + 1;
  const [saved] = await ctx.tx.insert(snapshots).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, month, basis: input.basis, revision, facts }).returning({ id: snapshots.id });
  const id = saved!.id;
  const assumptions = input.basis === 'contractual'
    ? await Promise.all(Array.from({ length: LocalDate.daysBetween(month, to) + 1 }, (_, offset) =>
        assumptionTimeline.at(ctx, { subjectId: input.legalEntityId, date: LocalDate.addDays(month, offset) }),
      ))
    : [];
  const uses = [...new Map(assumptions.flatMap(reading => reading.state === 'known' ? [[reading.id, reading] as const] : [])).values()];
  await costPeriods.lock(ctx, { kind: 'cost_snapshot', from: month, to: LocalDate.addDays(to, 1), artifact: { kind: costSnapshotKind, id }, uses });
  await recordAuditEvent(ctx, { action: 'compensation.cost.snapshot_taken', subject: { kind: costSnapshotKind, id, legalEntityId: input.legalEntityId }, ...(input.reason ? { reason: input.reason } : {}), changes: [{ table: snapshots, id, fields: [snapshots.facts, snapshots.revision] }] });
  await publish(ctx, costSnapshotTaken, { subject: { kind: costSnapshotKind, id }, data: { snapshotId: id, legalEntityId: input.legalEntityId } });
  return { id, revision };
});

export const costSnapshots = defineQuery('compensation.costSnapshots', async (ctx, input: { legalEntityId: Id; month: LocalDate; basis: CostBasis; groupBy?: PeopleCostInput['groupBy']; disclosure?: PeopleCostInput['disclosure'] }) => {
  const groupBy = input.groupBy ?? 'unit';
  const result = await readAggregate(ctx, {
    capability: COST_VIEW, ...(groupBy === 'relationship' ? {} : { entitlement: COST_VIEW }), classes: classesFor(input.basis),
    scope: scopeOf(input.legalEntityId), subject: populationSpine.subject, subjectKind: costSnapshotKind,
    describe: { operation: 'compensation.costSnapshots', month: input.month, legalEntityId: input.legalEntityId, groupBy },
    query: async ({ basis }) => {
      const minimum = basis === 'aggregate' ? (await readCompensationSettings(ctx)).minimum : undefined;
      const revisions = await ctx.tx.select().from(snapshots).where(monthScope(ctx, input)).orderBy(desc(snapshots.revision));
      return Promise.all(revisions.map(async ({ id, revision, month, createdAt, facts }) => {
        const previous = basis === 'aggregate'
          ? (await ctx.tx.select({ facts: snapshots.facts }).from(snapshots)
              .where(and(monthScope(ctx, { ...input, month: LocalDate.addMonths(month, -1) }), lte(snapshots.createdAt, createdAt)))
              .orderBy(desc(snapshots.revision)).limit(1))[0]?.facts
          : undefined;
        return { id, revision, month, createdAt, cells: project(facts, { ...input, groupBy }, basis === 'row_level', previous, minimum) };
      }));
    },
  });
  return result.value;
});
