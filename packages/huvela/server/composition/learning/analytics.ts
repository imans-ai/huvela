import { approvedTrainingRequestCosts, mandatoryTrainingFacts, trainingRecordFacts } from '../../areas/learning';
import { type FactSourceRegistration, type Measure, type MetricDefinition, registerFactSource, registerMetric } from '../../kernel/analytics';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';

const copy = 'huvela.learning.analytics';
const common = {
  version: 1, subject: 'relationship', supportsAsKnownAt: false, cacheable: false, restricted: 'excluded',
  closedThrough: async ctx => LocalDate.addDays(Instant.inZone(ctx.clock.now(), TimeZone.utc).date, -1),
} satisfies Partial<FactSourceRegistration>;
const relationship = { role: 'key', type: 'id', dataClass: 'development' } as const;
const date = { role: 'date', type: 'date', dataClass: 'development' } as const;
const quantity = { role: 'quantity', type: 'number', dataClass: 'development' } as const;

const records: FactSourceRegistration = {
  ...common, code: 'learning.training_records', grain: 'event', rows: trainingRecordFacts,
  columns: { relationship, date, hours: quantity, completed: { role: 'dimension', type: 'boolean', dataClass: 'development' } },
  coverage: async () => ({ completeSince: null, notes: [`${copy}.recordCoverage`] }),
  excludesKey: `${copy}.recordExclusions`,
};
const compliance: FactSourceRegistration = {
  ...common, code: 'learning.compliance_snapshots', grain: 'interval', rows: mandatoryTrainingFacts,
  columns: { relationship, from: { ...date, role: 'from' }, to: { ...date, role: 'to' }, required: quantity, compliant: quantity },
  coverage: async () => ({ completeSince: null, notes: [`${copy}.complianceCoverage`] }),
  excludesKey: `${copy}.complianceExclusions`,
};
const costs: FactSourceRegistration = {
  ...common, code: 'learning.approved_request_costs', grain: 'event', rows: approvedTrainingRequestCosts,
  columns: { relationship, date, amount: { ...quantity, type: 'decimal' }, currency: { role: 'dimension', type: 'code', dataClass: 'development', labelKey: `${copy}.currency` } },
  coverage: async () => ({ completeSince: null, notes: [`${copy}.costCoverage`] }),
  excludesKey: `${copy}.costExclusions`,
};

function metric(code: string, source: FactSourceRegistration, definition: Omit<MetricDefinition, 'version' | 'change' | 'formulaKey' | 'changelogKey' | 'tier' | 'zeroDenominator'>): void {
  registerMetric({ code: `learning.${code}`, labelKey: `${copy}.${code}.label`, definition: {
    ...definition, version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.${code}.formula`,
    tier: 'sensitive', zeroDenominator: 'not_applicable', exclusionsKey: source.excludesKey,
  } });
}

const periodOf = (on: LocalDate) => ({ from: LocalDate.addDays(on, -7), to: on });
const snapshot = (column: string): Measure => ({ source: compliance.code, window: 'reference_date', kind: 'sum', column });
const scopes = ['legal_entity', 'establishment', 'unit'];
const learningView = 'huvela.learning.view';

export function register(): void {
  for (const source of [records, compliance, costs]) registerFactSource(source);
  metric('training_hours', records, {
    aggregation: 'sum', of: { source: records.code, window: 'in_period', kind: 'sum', column: 'hours' },
    unit: 'hours', additivity: 'additive', dimensions: scopes, filters: scopes, capability: learningView,
    fixture: { query: on => ({ period: periodOf(on) }), expected: 4 },
  });
  metric('training_completion', records, {
    aggregation: 'count', of: { source: records.code, window: 'in_period', kind: 'rows', where: { completed: ['true'] } },
    unit: 'count', additivity: 'additive', dimensions: scopes, filters: scopes, capability: learningView,
    fixture: { query: on => ({ period: periodOf(on) }), expected: 2 },
  });
  metric('mandatory_training_compliance', compliance, {
    aggregation: 'ratio', numerator: snapshot('compliant'), denominator: snapshot('required'), scale: 100,
    unit: 'percent', additivity: 'non_additive', dimensions: scopes, filters: scopes, capability: 'huvela.learning.compliance',
    // The demo's factory cohort has 52 due requirements and one current holding that meets its requirement.
    fixture: { query: on => ({ period: { from: on, to: on } }), expected: 1.923077 },
  });
  metric('approved_training_request_cost', costs, {
    aggregation: 'sum', of: { source: costs.code, window: 'in_period', kind: 'sum', column: 'amount' },
    unit: 'money', additivity: 'additive', dimensions: [...scopes, 'currency'], filters: [...scopes, 'currency'], capability: 'huvela.learning.manage',
    fixture: { query: on => ({ period: periodOf(on), filters: { currency: ['BRL'] } }), expected: 0 },
  });
}
