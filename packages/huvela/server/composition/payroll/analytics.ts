import { payrollCostCapability, payrollCostClosedThrough, payrollCostFacts } from '../../areas/payroll';
import { type FactSourceRegistration, registerFactSource, registerMetric } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';

const copy = 'huvela.payroll.analytics';
const dataClass = 'payroll_financial';
const costSource: FactSourceRegistration = {
  code: 'payroll.actual_cost_facts',
  version: 1,
  grain: 'period',
  subject: 'relationship',
  columns: {
    relationship: { role: 'key', type: 'id', dataClass: 'employment' },
    from: { role: 'from', type: 'date', dataClass: 'employment' },
    to: { role: 'to', type: 'date', dataClass: 'employment' },
    component: { role: 'dimension', type: 'code', dataClass, labelKey: `${copy}.component` },
    currency: { role: 'dimension', type: 'code', dataClass, labelKey: `${copy}.currency` },
    amount: { role: 'quantity', type: 'decimal', dataClass },
  },
  closedThrough: (ctx, scope) => payrollCostClosedThrough(ctx, scope.kind === 'legal_entity' ? Id.parse(scope.id) : undefined),
  supportsAsKnownAt: false,
  coverage: async () => ({ completeSince: null, notes: [`${copy}.coverage`] }),
  excludesKey: `${copy}.exclusions`,
  restricted: 'excluded',
  async rows(ctx, { scope, period, relationshipIds, filters }) {
    const rows = await payrollCostFacts(ctx, { relationshipIds, period,
      ...(scope.kind === 'legal_entity' ? { legalEntityId: Id.parse(scope.id) } : {}) });
    const valued = rows.filter(row => !filters.currency || filters.currency.includes(row.currency));
    // An empty month in a trend must not turn a document-only return into zero cost.
    for (let month = LocalDate.startOfMonth(period.from); month <= period.to; month = LocalDate.addMonths(month, 1)) {
      const from = LocalDate.max(month, period.from);
      const to = LocalDate.min(LocalDate.endOfMonth(month), period.to);
      if (!valued.some(row => row.from <= to && row.to >= from)) {
        throw new HuvelaError('unsupported', { i18nKey: `${copy}.noCoverage` });
      }
    }
    return rows;
  },
};

export function register(): void {
  registerFactSource(costSource);
  registerMetric({
    code: 'payroll.actual_payroll_cost',
    labelKey: `${copy}.label`,
    definition: {
      version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.formula`,
      aggregation: 'sum', of: { source: costSource.code, window: 'in_period', kind: 'sum', column: 'amount' },
      unit: 'money', additivity: 'additive', dimensions: ['component', 'currency'], filters: ['component', 'currency'],
      tier: 'sensitive', capability: payrollCostCapability, drill: null, zeroDenominator: 'not_applicable', exclusionsKey: `${copy}.exclusions`,
      fixture: {
        query: on => ({ period: { from: LocalDate.startOfMonth(on), to: LocalDate.endOfMonth(on) } }),
        expected: 106.25,
      },
    },
  });
}
