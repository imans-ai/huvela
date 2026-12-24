import { analyticsCostFacts, budgetVariance, equityCycleFigure, equityRun, equityRuns, peopleBudgets, peopleCost, positionInRange } from '../../areas/compensation';
import { equityReportingPort } from '../../areas/compensation/ports';
import { populationSpine } from '../../areas/people';
import { covers } from '../../kernel/access';
import { type FactSourceRegistration, type Measure, type MetricDefinition, type ReleasedCell, type ReleasedCellsRegistration, type SourceColumn, registerBoard, registerFactSource, registerMetric, registerOfficialFigure, registerReleasedCells } from '../../kernel/analytics';
import { capability } from '../../kernel/country';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { getLegalEntity } from '../../kernel/structure';
import { LocalDate } from '../../kernel/time';

const key = 'huvela.compensation.equity';
const copy = 'huvela.compensation.analytics';
const permission = 'huvela.people_cost.view';

const equity: ReleasedCellsRegistration = {
  code: 'compensation.equity_runs',
  labelKey: `${key}.releasedRuns`,
  permission: 'huvela.pay_equity.view',
  async read(ctx, { scope, period }) {
    const cells: ReleasedCell[] = [];
    let releasedAt: Awaited<ReturnType<typeof equityRun>>['releasedAt'] = null;
    if (scope.kind === 'organization' || scope.kind === 'legal_entity') {
      const runs = await equityRuns(ctx, { ...period, ...(scope.kind === 'legal_entity' ? { legalEntityId: scope.id } : {}) });
      for (const { id } of runs) {
        // The owner requires a grant over the run's whole Legal Entity, not just a unit.
        const run = await equityRun(ctx, { runId: id }).catch((error: unknown) => {
          if (HuvelaError.is(error) && error.code === 'no_access') return null;
          throw error;
        });
        if (!run?.releasedAt) continue;
        releasedAt ??= run.releasedAt;
        for (const cell of run.snapshot.cells) {
          for (const [measure, gap] of [['mean_gap', cell.meanGap], ['median_gap', cell.medianGap]] as const) {
            const value = cell.state === 'shown' && gap !== null ? Number(gap) : null;
            const state = cell.state === 'suppressed' ? 'suppressed' : value === null ? 'not_applicable' : 'value';
            cells.push({ key: JSON.stringify([id, cell.group, cell.band, measure]),
              coordinates: { run: id, cohort: cell.group, band: cell.band, measure },
              state, value, reason: state === 'not_applicable' ? 'zero_denominator' : null });
          }
        }
      }
    }
    return { ruleKey: `${key}.releasedRunsRule`, releasedAt, cells };
  },
};

const noCoverage = () => new HuvelaError('unsupported', { i18nKey: `${copy}.noCoverage` });
const column = (role: SourceColumn['role'], type: SourceColumn['type'], dataClass: SourceColumn['dataClass'] = 'compensation'): SourceColumn => ({ role, type, dataClass });
const sourceDefaults = {
  version: 1,
  subject: 'relationship',
  closedThrough: populationSpine.closedThrough,
  coverage: populationSpine.coverage,
  restricted: 'excluded',
  supportsAsKnownAt: false,
  excludesKey: `${copy}.exclusions`,
} as const;

function costSource(name: string, basis: 'actual' | 'contractual', source: 'live' | 'snapshot' | 'accrued', fte = false): FactSourceRegistration {
  return {
    ...sourceDefaults,
    code: `compensation.${name}`,
    grain: source === 'accrued' ? 'interval' : 'event',
    columns: {
      relationship: column('key', 'id'),
      ...(source === 'accrued' ? { from: column('from', 'date', 'employment'), to: column('to', 'date', 'employment') } : { day: column('date', 'date', 'employment') }),
      amount: column('quantity', 'decimal', basis === 'actual' ? 'payroll_financial' : 'compensation'),
      ...(!fte ? { currency: { ...column('dimension', 'code'), labelKey: `${copy}.currency` } } : {}),
    },
    async rows(ctx, { scope, filters, relationshipIds, period }) {
      if (scope.kind !== 'legal_entity' && scope.kind !== 'organization') throw noCoverage();
      const legalEntityId = scope.kind === 'legal_entity' ? Id.parse(scope.id) : undefined;
      // Snapshot amounts and accruals are monthly. Do not report a partial month as the month's result.
      if ((source !== 'live' || fte) && (period.from !== LocalDate.startOfMonth(period.from) || period.to !== LocalDate.endOfMonth(period.to))) throw noCoverage();
      const facts = await analyticsCostFacts(ctx, { period, ...(legalEntityId ? { legalEntityId } : {}), relationshipIds, basis, source });
      if (fte) {
        const stock = facts.filter(row => row.component === 'fte');
        if (stock.some(row => row.status === 'unavailable')) throw noCoverage();
        return stock.filter(row => row.fte !== null).map(row => ({ relationship: row.relationshipId, day: row.day, amount: row.fte }));
      }
      const currencies = filters.currency;
      if (currencies && currencies.length !== 1) throw noCoverage();
      const money = facts.filter(row => row.component !== 'fte' && (!currencies || !row.currency || row.currency === currencies[0]));
      // No currency conversion and no partial sum when a required component is unknown.
      if (!money.length || money.some(row => row.amount === null || row.currency === null) || new Set(money.map(row => row.currency)).size !== 1) throw noCoverage();
      if (source !== 'live') {
        const months = new Set(money.map(row => LocalDate.startOfMonth(row.day)));
        for (let month = period.from; month <= period.to; month = LocalDate.addMonths(month, 1)) {
          if (!months.has(month)) throw noCoverage();
        }
      }
      if (source === 'accrued') return money.map(row => ({ relationship: row.relationshipId, from: row.day, to: row.day, amount: row.amount, currency: row.currency }));
      return money.map(row => ({ relationship: row.relationshipId, day: row.day, amount: row.amount, currency: row.currency }));
    },
  };
}

const liveContractual = costSource('contractual_cost_facts', 'contractual', 'live');
const liveActual = costSource('actual_cost_facts', 'actual', 'live');
const frozenContractual = costSource('contractual_snapshot_facts', 'contractual', 'snapshot');
const frozenActual = costSource('actual_snapshot_facts', 'actual', 'snapshot');
const accrued = costSource('accrued_vacation_facts', 'contractual', 'accrued');
const fte = costSource('cost_fte_facts', 'contractual', 'live', true);

const compaRatio: FactSourceRegistration = {
  ...sourceDefaults,
  code: 'compensation.compa_ratio_facts',
  grain: 'interval',
  columns: {
    relationship: column('key', 'id', 'employment'),
    from: column('from', 'date', 'employment'),
    to: column('to', 'date', 'employment'),
    compa_band: { ...column('dimension', 'code'), labelKey: `${copy}.compaBand` },
  },
  async rows(ctx, { relationshipIds, period }) {
    if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
    const rows = [];
    for (let month = LocalDate.startOfMonth(period.from); month <= period.to; month = LocalDate.addMonths(month, 1)) {
      const date = LocalDate.min(LocalDate.endOfMonth(month), period.to);
      for (const { relationshipId, pay } of await positionInRange(ctx, { relationshipIds, date })) {
        if (pay.status !== 'measured' || pay.compaRatio === null) continue;
        const ratio = Number(pay.compaRatio);
        rows.push({ relationship: relationshipId, from: date, to: date, compa_band: ratio < 0.8 ? 'below_80' : ratio < 1 ? '80_to_99' : ratio < 1.2 ? '100_to_119' : '120_or_more' });
      }
    }
    return rows;
  },
};

const sum = (source: FactSourceRegistration): Measure => ({ source: source.code, window: 'in_period', kind: 'sum', column: 'amount' });
const money = (source: FactSourceRegistration) => ({ aggregation: 'sum', unit: 'money', additivity: 'additive', of: sum(source) }) as const;

function metric(name: string, parts: Pick<MetricDefinition, 'aggregation' | 'unit' | 'additivity' | 'of' | 'numerator' | 'denominator' | 'requiredDimensions'>, expected: number, dimensions: readonly string[] = ['currency']) {
  registerMetric({
    code: `compensation.${name}`,
    labelKey: `${copy}.${name}.label`,
    definition: {
      ...parts,
      version: 1,
      change: 'compatible',
      changelogKey: `${copy}.initial`,
      formulaKey: `${copy}.${name}.formula`,
      exclusionsKey: `${copy}.exclusions`,
      tier: 'sensitive',
      capability: permission,
      dimensions,
      filters: dimensions.includes('currency') ? ['currency'] : [],
      zeroDenominator: 'not_applicable',
      drill: null,
      fixture: { query: on => ({ period: { from: LocalDate.startOfMonth(on), to: LocalDate.endOfMonth(on) }, granularity: 'month' }), expected },
    },
  });
}

function costTile(basis: 'contractual' | 'actual'): ReleasedCellsRegistration {
  return {
    code: `compensation.${basis}_cost_cells`,
    permission,
    labelKey: `${copy}.${basis}_people_cost.label`,
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization' && scope.kind !== 'legal_entity') throw noCoverage();
      const population = scope.kind === 'legal_entity' ? { legalEntityId: Id.parse(scope.id) } : {};
      // Reuse the entire table release, including its parallel breakdowns and prior-month members.
      const rows = await peopleCost(ctx, { population, period, basis, groupBy: 'unit' });
      const cells = rows.map(({ legalEntityId, keyId, month, currency, component, amount, fte, reason }): ReleasedCell => {
        const measured = component === 'fte' ? fte : amount;
        return {
          key: JSON.stringify([legalEntityId, keyId, month, currency, component]),
          coordinates: { legal_entity: legalEntityId, unit: keyId, month, currency, component },
          state: reason !== null ? 'suppressed' : measured === null ? 'unavailable' : 'value',
          value: reason === null && measured !== null ? Number(measured) : null,
          reason: reason ?? (measured === null ? 'no_coverage' : null),
        };
      });
      return { ruleKey: `${copy}.costRule`, releasedAt: null, cells };
    },
  };
}

const budget: ReleasedCellsRegistration = {
  code: 'compensation.budget_variance',
  permission,
  labelKey: `${copy}.budgetVariance`,
  async read(ctx, { scope, period }) {
    if (scope.kind !== 'organization' || !await covers(ctx, { capability: permission, classes: ['compensation', 'compensation_planning', 'payroll_financial'], scope: {} })) throw new HuvelaError('no_access');
    const cells: ReleasedCell[] = [];
    for (const plan of (await peopleBudgets(ctx, {})).filter(plan => plan.state === 'approved')) {
      for (const row of await budgetVariance(ctx, { versionId: plan.id, period })) {
        const delta = row.actualVariance;
        cells.push({
          key: JSON.stringify([plan.id, row.legalEntityId, row.keyId, row.month, row.currency]),
          coordinates: { version: plan.id, legal_entity: row.legalEntityId, [plan.axis]: row.keyId, month: row.month, currency: row.currency },
          state: delta === null ? 'unavailable' : 'value', value: delta === null ? null : Number(delta), reason: delta === null ? 'no_coverage' : null,
        });
      }
    }
    return { ruleKey: `${copy}.budgetRule`, releasedAt: null, cells };
  },
};

export function register(): void {
  registerOfficialFigure({
    code: 'compensation.equal_pay_cycle', scopeKind: 'establishment', capability: 'huvela.pay_equity.run', legalBasis: 'Lei 14.611/2023',
    async applicability(ctx, { legalEntityId }, date) {
      return legalEntityId !== null && capability(await getLegalEntity(ctx, { id: legalEntityId }), equityReportingPort, date).level !== 'unsupported';
    },
    async read(ctx, { scope }, on) {
      return scope.kind === 'establishment' ? equityCycleFigure(ctx, { establishmentId: scope.id, on }) : { status: 'unsupported' };
    },
    ownerRoute: ({ ownerId }) => `/huvela/compensation/equity/reports${ownerId ? `/${ownerId}` : ''}`,
  });
  for (const source of [liveContractual, liveActual, frozenContractual, frozenActual, accrued, fte, compaRatio]) registerFactSource(source);
  metric('contractual_people_cost', money(liveContractual), 3080);
  metric('actual_people_cost', money(liveActual), 3000);
  metric('contractual_cost_snapshot', money(frozenContractual), 3080);
  metric('actual_cost_snapshot', money(frozenActual), 3000);
  metric('accrued_vacation_cost', { ...money(accrued), additivity: 'semi_additive_time', of: { ...sum(accrued), window: 'reference_date' } }, 450);
  metric('cost_per_fte', { aggregation: 'ratio', additivity: 'non_additive', unit: 'money', numerator: sum(liveContractual), denominator: sum(fte) }, 3080, []);
  metric('compa_ratio_distribution', { aggregation: 'count', unit: 'count', additivity: 'semi_additive_time', of: { source: compaRatio.code, kind: 'rows', window: 'reference_date' }, requiredDimensions: ['compa_band'] }, 3, ['compa_band']);
  for (const released of [equity, costTile('actual'), costTile('contractual'), budget]) registerReleasedCells(released);
  registerBoard({ code: 'compensation.cost', labelKey: `${copy}.board`, audience: 'hr', permission: 'huvela.insights.view', tiles: [
    { key: 'contractual', released: 'compensation.contractual_cost_cells', display: 'table', months: 1 },
    { key: 'actual', released: 'compensation.actual_cost_cells', display: 'table', months: 1 },
    { key: 'budget', released: budget.code, display: 'table', months: 1 },
  ] });
}
