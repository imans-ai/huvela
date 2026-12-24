import { type AccessScope, covers, readAggregate } from '../../../kernel/access';
import type { StandardScope } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { Rate } from '../../../kernel/quantities';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { createPlannedPositions as planPositions, listCostCentres, orgSettings, resolveStructure, unitTree } from '../../org';
import { type PopulationSpineRow, allocations, populationSpine, spine } from '../../people';
import { type Bucket, type Contribution, bridgeBuckets } from './domain/bridge';
import { type PlanLine as Line, workforceSources } from './ports';

export const WORKFORCE_VIEW = 'huvela.insights.workforce_view';
export const PLAN_VIEW = 'huvela.people_budget_plan.view';
export const PLAN_CARD = 'insights.plan-versus-actual';

type Axis = 'unit' | 'cost_centre';
type Capability = typeof WORKFORCE_VIEW | typeof PLAN_VIEW;
interface BridgeInput { readonly versionId?: Id; readonly scope: StandardScope; readonly month: LocalDate }
interface CapacityInput { readonly legalEntityId: Id; readonly unitId: Id; readonly costCentreId: Id | null; readonly requisitionId?: Id; readonly fte: string; readonly on: LocalDate }

const monthEnd = (month: LocalDate) => LocalDate.addDays(LocalDate.addMonths(LocalDate.startOfMonth(month), 1), -1);
const onDay = (row: { from: LocalDate; to: LocalDate | null }, day: LocalDate) => row.from <= day && (row.to === null || row.to >= day);
const negative = (fte: string) => Rate.zero.minus(Rate.parse(fte)).toDecimalString();
const coversScope = (ctx: OperationContext, capability: Capability, scope: AccessScope) => covers(ctx, { capability, classes: [], scope });

function grantsFor(scope: StandardScope): AccessScope {
  if (scope.kind === 'legal_entity') return { legalEntityIds: [Id.parse(scope.id)] };
  if (scope.kind === 'unit') return { unitIds: [Id.parse(scope.id)] };
  return {};
}

async function approvedPlan(ctx: OperationContext, month: LocalDate, versionId?: Id) {
  const version = (await workforceSources().plans(ctx)).find(item => item.state === 'approved' && item.year === Number(month.slice(0, 4)) && (!versionId || versionId === item.id));
  if (!version) return null;
  const lines = (await workforceSources().lines(ctx, { versionId: version.id })).filter(line => line.month === month && line.plannedFte !== null);
  return { version, lines };
}

async function calculate(ctx: OperationContext, input: {
  scope: StandardScope;
  cover: AccessScope;
  capability: Capability;
  axis: Axis;
  month: LocalDate;
  asOf: LocalDate;
  lines: readonly Line[];
  excludeRequisitionId?: Id;
}) {
  const { scope, cover, axis, month, asOf } = input;
  const end = monthEnd(month);
  const asOfStock = asOf < end ? asOf : end;
  const period = { from: LocalDate.addDays(asOfStock < month ? asOfStock : month, -1), to: end };
  const tree = scope.kind === 'unit' ? await unitTree(ctx, { on: end }) : null;
  const parents = new Map(tree?.units.map(unit => [unit.id, unit.parentId]));
  const unitInScope = (unitId: Id | null) => {
    if (scope.kind !== 'unit') return true;
    for (let current = unitId; current; current = parents.get(current) ?? null) if (current === scope.id) return true;
    return false;
  };
  const entityId = cover.legalEntityIds?.[0];
  const matches = (row: { legalEntityId: string; establishmentId?: string | null }) => (!entityId || row.legalEntityId === entityId)
    && (scope.kind !== 'establishment' || row.establishmentId === scope.id);

  const { value } = await readAggregate(ctx, {
    capability: input.capability, classes: [], scope: cover, subject: populationSpine.subject, subjectKind: populationSpine.subjectKind,
    describe: { metric: 'insights.workforce_bridge', from: month, to: end },
    async query({ where }) {
      const allowed = (await populationSpine.rows(ctx, { where, period, asKnownAt: null })).filter(row => !row.restricted && matches(row));
      const ids = [...new Set(allowed.map(row => row.relationshipId))];
      const [alloc, slots] = await Promise.all([
        axis === 'cost_centre' ? allocations(ctx, { period, relationshipIds: ids }) : [],
        workforceSources().slots(ctx, { on: asOfStock, legalEntityId: entityId }),
      ]);
      const byRelationship = new Map<Id, typeof alloc>();
      for (const row of alloc) {
        const list = byRelationship.get(row.relationshipId) ?? [];
        list.push(row);
        byRelationship.set(row.relationshipId, list);
      }
      const rows = new Map<string, { legalEntityId: Id; keyId: Id | null; items: Contribution[]; hires: Rate; exits: Rate; transfers: Rate; headcount: number; incomplete: boolean }>();
      function rowFor(legalEntityId: Id, keyId: Id | null) {
        const key = `${legalEntityId}:${keyId ?? ''}`;
        const row = rows.get(key) ?? { legalEntityId, keyId, items: [], hires: Rate.zero, exits: Rate.zero, transfers: Rate.zero, headcount: 0, incomplete: false };
        rows.set(key, row);
        return row;
      }
      const candidates = [];
      for (const line of input.lines) {
        // Budget lines have no Establishment coordinate; unit-only scopes cannot apportion Cost Centre stock.
        if (!matches(line) || (scope.kind === 'unit' && (axis !== 'unit' || !unitInScope(line.keyId)))) continue;
        if (line.plannedFte === null) continue;
        rowFor(line.legalEntityId, line.keyId).items.push({ bucket: 'plan', fte: line.kind === 'reduction' ? negative(line.plannedFte) : line.plannedFte });
        if (axis === 'unit' && line.kind === 'addition' && line.jobId && !line.positionId && Rate.parse(line.plannedFte).compare(Rate.zero) > 0) candidates.push(line);
      }

      const add = (row: PopulationSpineRow, on: LocalDate, bucket: Bucket | 'hires' | 'exits' | 'transfers', sign = 1) => {
        const fte = row.fullTimeEquivalent === null ? null : Rate.parse(row.fullTimeEquivalent);
        const total = fte && (sign < 0 ? Rate.zero.minus(fte) : fte);
        const put = (keyId: Id | null, share: Rate) => {
          const target = rowFor(Id.parse(row.legalEntityId), keyId);
          if (axis === 'unit' && bucket === 'actual') target.headcount += 1;
          if (total === null) {
            if (bucket === 'actual' || bucket === 'arriving') target.incomplete = true;
            return;
          }
          const portion = total.times(share);
          if (bucket === 'hires' || bucket === 'exits' || bucket === 'transfers') target[bucket] = target[bucket].plus(portion);
          else target.items.push({ bucket, fte: portion.toDecimalString() });
        };
        if (axis === 'unit') put(row.unitId, Rate.one);
        else {
          let remainder = Rate.one;
          for (const allocation of byRelationship.get(row.relationshipId) ?? []) {
            if (!onDay(allocation, on)) continue;
            const share = Rate.parse(allocation.share);
            put(allocation.costCentreId, share);
            remainder = remainder.minus(share);
          }
          if (remainder.compare(Rate.zero) > 0) put(null, remainder);
        }
      };

      const previous = new Map<Id, PopulationSpineRow>();
      for (const row of allowed) {
        const prior = previous.get(row.relationshipId);
        previous.set(row.relationshipId, row);
        if (row.values.counts_as_headcount !== 'true') continue;
        const included = scope.kind !== 'unit' || row.units.includes(scope.id);
        if (included && onDay(row, asOfStock)) add(row, asOfStock, 'actual');
        if (included && row.from === row.relationshipStart && row.from > asOfStock && row.from <= end) add(row, row.from, 'arriving');
        if (included && row.ending && row.ending.lastDay >= asOfStock && row.ending.lastDay < end) add(row, row.ending.lastDay, 'arriving', -1);
        if (included && row.from === row.relationshipStart && row.from >= month && row.from <= asOfStock) {
          if (row.values.succession_kind === 'group_transfer') add(row, row.from, 'transfers');
          else if (row.values.succession_kind === null || row.values.succession_kind === 'rehire') add(row, row.from, 'hires');
        }
        if (included && row.ending && row.ending.lastDay >= month && row.ending.lastDay <= asOfStock) {
          if (!row.ending.chained) add(row, row.ending.lastDay, 'exits');
          else if (row.values.succession_kind !== 'conversion') add(row, row.ending.lastDay, 'transfers', -1);
        }
        if (prior && prior.unitId !== row.unitId && prior.to === LocalDate.addDays(row.from, -1) && row.from >= month && row.from <= asOfStock && prior.values.counts_as_headcount === 'true') {
          if (scope.kind !== 'unit' || prior.units.includes(scope.id)) add(prior, prior.to, 'transfers', -1);
          if (included) add(row, row.from, 'transfers');
        }
      }

      const replacementIds = [...new Set(slots.flatMap(slot => slot.replacesRelationshipId ? [slot.replacesRelationshipId] : []))];
      const endings = new Set((await spine(ctx, { period: { from: LocalDate.parse('1900-01-01'), to: end }, relationshipIds: replacementIds }))
        .filter(row => row.ending && !row.ending.chained && row.ending.lastDay < end).map(row => row.relationshipId));
      for (const slot of slots) {
        if (!matches(slot) || !unitInScope(slot.unitId) || slot.requisitionId === input.excludeRequisitionId) continue;
        if (slot.kind === 'replacement' && (!slot.replacesRelationshipId || !endings.has(slot.replacesRelationshipId))) continue;
        rowFor(slot.legalEntityId, axis === 'unit' ? slot.unitId : slot.costCentreId).items.push({ bucket: 'committed', fte: slot.fte });
      }

      const buckets = [...rows.values()].map(({ items, incomplete, hires, exits, transfers, ...row }) => {
        const stock = bridgeBuckets(items);
        return { ...row, ...stock, headcount: axis === 'unit' ? row.headcount : null, actual: incomplete ? null : stock.actual,
          openToHire: incomplete ? null : stock.openToHire, hires: hires.toDecimalString(), exits: exits.toDecimalString(), transfers: transfers.toDecimalString() };
      });
      return { buckets, candidates: candidates.filter(line => buckets.some(row => row.legalEntityId === line.legalEntityId && row.keyId === line.keyId && row.openToHire !== null && Rate.parse(row.openToHire).compare(Rate.zero) > 0)) };
    },
  });
  return value;
}

export const workforceBridge = defineQuery('insights.workforceBridge', async (ctx, input: BridgeInput) => {
  const { scope } = input;
  const site = scope.kind === 'establishment' ? (await listEstablishments(ctx, { includeInactive: true })).find(item => item.id === scope.id) : null;
  if (scope.kind === 'establishment' && !site) throw new HuvelaError('not_found');
  const cover = site ? { legalEntityIds: [site.legalEntityId] } : grantsFor(input.scope);
  if (!await coversScope(ctx, WORKFORCE_VIEW, cover)) throw new HuvelaError('no_access');
  const month = LocalDate.startOfMonth(input.month);
  const plan = await coversScope(ctx, PLAN_VIEW, cover) ? await approvedPlan(ctx, month, input.versionId) : null;
  if (input.versionId && !plan) throw new HuvelaError('not_found');
  const axis = plan?.version.axis ?? 'unit';
  const asOf = today(ctx.clock, TimeZone.utc);
  const { buckets, candidates } = await calculate(ctx, { scope: input.scope, cover, capability: WORKFORCE_VIEW, axis, month, asOf, lines: plan?.lines ?? [] });
  const keyIds = [...new Set(buckets.flatMap(row => row.keyId ? [row.keyId] : []))];
  const on = monthEnd(month);
  const labels = axis === 'unit'
    ? new Map(Object.entries((await resolveStructure(ctx, { on, unitIds: keyIds })).units).map(([id, view]) => [id, view.label]))
    : new Map((await Promise.all([...new Set(buckets.map(row => row.legalEntityId))].map(legalEntityId => listCostCentres(ctx, { on, legalEntityId })))).flat().map(centre => [String(centre.id), centre.name]));
  return { month, axis, asOf, versionId: plan?.version.id ?? null, rows: buckets.map(row => ({ ...row, label: row.keyId ? labels.get(row.keyId) ?? null : null })),
    positionLines: ctx.can('huvela.org.manage') && (await orgSettings(ctx, {})).positionManagement ? candidates.map(({ id, keyId, plannedFte }) => ({ id, keyId, plannedFte })) : [] };
});

export const workforceScopes = defineQuery('insights.workforceScopes', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(WORKFORCE_VIEW)) throw new HuvelaError('no_permission');
  const [entities, tree] = await Promise.all([listLegalEntities(ctx, { includeInactive: true }), unitTree(ctx, {})]);
  const legalEntities = [];
  const units = [];
  for (const { id, displayName } of entities) if (await coversScope(ctx, WORKFORCE_VIEW, { legalEntityIds: [id] })) legalEntities.push({ id, label: displayName });
  for (const { id, name } of tree.units) if (await coversScope(ctx, WORKFORCE_VIEW, { unitIds: [id] })) units.push({ id, label: name });
  const organization = await coversScope(ctx, WORKFORCE_VIEW, {});
  return { legalEntities, units, organization };
});

export const capacityFor = defineQuery('insights.capacityFor', async (ctx, input: CapacityInput): Promise<{
  status: 'within' | 'exceeds' | 'no_plan' | 'unavailable'; planVersion: Id | null;
}> => {
  const unavailable = { status: 'unavailable', planVersion: null } as const;
  if (!ctx.can(PLAN_VIEW)) return unavailable;
  const unitCover = { legalEntityIds: [input.legalEntityId], unitIds: [input.unitId] };
  if (!await coversScope(ctx, PLAN_VIEW, unitCover)) return unavailable;
  const month = LocalDate.startOfMonth(input.on);
  const plan = await approvedPlan(ctx, month);
  if (!plan) return { status: 'no_plan', planVersion: null };
  const axis = plan.version.axis;
  const cover = axis === 'unit' ? unitCover : { legalEntityIds: [input.legalEntityId] };
  if (!await coversScope(ctx, PLAN_VIEW, cover) || (axis === 'cost_centre' && !input.costCentreId)) return unavailable;
  const key = axis === 'unit' ? input.unitId : input.costCentreId;
  const scope = axis === 'unit' ? { kind: 'unit', id: input.unitId } as const : { kind: 'legal_entity', id: input.legalEntityId } as const;
  const { buckets } = await calculate(ctx, { scope, cover, capability: PLAN_VIEW, axis, month, asOf: input.on, lines: plan.lines, excludeRequisitionId: input.requisitionId });
  const row = buckets.find(row => row.keyId === key && row.legalEntityId === input.legalEntityId);
  const planVersion = plan.version.id;
  if (row?.plan == null) return { status: 'no_plan', planVersion };
  if (row.openToHire === null) return { status: 'unavailable', planVersion };
  return { status: Rate.parse(row.openToHire).compare(Rate.parse(input.fte)) >= 0 ? 'within' : 'exceeds', planVersion };
});

export const createPlannedPositions = defineCommand('insights.createPlannedPositions', async (ctx, input: BridgeInput & { versionId: Id; lineIds: readonly Id[] }) => {
  if (!ctx.can('huvela.org.manage')) throw new HuvelaError('no_permission');
  const bridge = await workforceBridge(ctx, input);
  const allowed = new Set(bridge.positionLines.map(line => line.id));
  const lines = new Map((await workforceSources().lines(ctx, { versionId: input.versionId })).map(line => [line.id, line]));
  return planPositions(ctx, {
    budgetVersionRef: input.versionId,
    lines: input.lineIds.map((id) => {
      const line = lines.get(id);
      if (!line?.jobId || line.plannedFte === null || !allowed.has(id)) throw new HuvelaError('invalid_input', { details: { field: 'lineIds' } });
      return { budgetLineRef: id, unitId: line.keyId, legalEntityId: line.legalEntityId, jobId: line.jobId, fte: line.plannedFte, from: line.month };
    }),
  });
});

/** The Home summary reads plan stock only, including for readers without the bridge capability. */
export const planCard = defineQuery('insights.planCard', async (ctx, _input: Record<string, never>) => {
  const month = LocalDate.startOfMonth(today(ctx.clock, TimeZone.utc));
  const plan = await approvedPlan(ctx, month);
  if (!plan?.lines.length) return null;
  const covered = await coversScope(ctx, WORKFORCE_VIEW, {});
  const bridge = covered && await coversScope(ctx, PLAN_VIEW, {}) ? await workforceBridge(ctx, { scope: { kind: 'organization' }, month }) : null;
  const total = bridgeBuckets(plan.lines.flatMap((line): Contribution[] => line.plannedFte === null ? [] : [{ bucket: 'plan', fte: line.kind === 'reduction' ? negative(line.plannedFte) : line.plannedFte }]));
  return { month, planned: total.plan, actual: bridge && bridge.rows.every(row => row.actual !== null) ? bridge.rows.reduce((sum, row) => sum.plus(Rate.parse(row.actual ?? '0')), Rate.zero).toDecimalString() : null, canOpen: covered && bridge !== null };
});
