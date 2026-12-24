import { benefitCostFacts } from '../../areas/benefits';
import { populationSpine } from '../../areas/people';
import { type FactSourceRegistration, registerFactSource, registerMetric } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';

const copy = 'huvela.benefits.analytics';
const capability = 'huvela.benefits.view';
const noCoverage = () => new HuvelaError('unsupported', { i18nKey: `${copy}.noCoverage` });
const source: FactSourceRegistration = {
  code: 'benefits.employer_cost_facts',
  version: 1,
  grain: 'period',
  subject: 'relationship',
  columns: {
    relationship: { role: 'key', type: 'id', dataClass: 'employment' },
    from: { role: 'from', type: 'date', dataClass: 'employment' },
    to: { role: 'to', type: 'date', dataClass: 'employment' },
    currency: { role: 'dimension', type: 'code', dataClass: 'payroll_financial', labelKey: `${copy}.currency` },
    amount: { role: 'quantity', type: 'decimal', dataClass: 'payroll_financial' },
  },
  closedThrough: populationSpine.closedThrough,
  supportsAsKnownAt: false,
  coverage: async () => ({ completeSince: null, notes: [`${copy}.coverage`] }),
  excludesKey: `${copy}.exclusions`,
  restricted: 'excluded',
  async rows(ctx, { scope, period, relationshipIds, filters }) {
    if (period.from !== LocalDate.startOfMonth(period.from) || period.to !== LocalDate.endOfMonth(period.to)) throw noCoverage();
    const rows = await benefitCostFacts(ctx, { relationshipIds, period,
      ...(scope.kind === 'legal_entity' ? { legalEntityId: Id.parse(scope.id) } : {}) });
    const valuedMonths = new Set(rows.filter(row => !filters.currency || filters.currency.includes(row.currency)).map(row => row.from));
    for (let month = period.from; month <= period.to; month = LocalDate.addMonths(month, 1)) {
      if (!valuedMonths.has(month)) throw noCoverage();
    }
    return rows;
  },
};

export function register(): void {
  registerFactSource(source);
  registerMetric({
    code: 'benefits.benefit_cost',
    labelKey: `${copy}.label`,
    definition: {
      version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.formula`,
      aggregation: 'sum', of: { source: source.code, window: 'in_period', kind: 'sum', column: 'amount' },
      unit: 'money', additivity: 'additive', dimensions: ['currency'], filters: ['currency'],
      tier: 'sensitive', capability, drill: null, zeroDenominator: 'not_applicable', exclusionsKey: `${copy}.exclusions`,
      fixture: {
        query: on => ({ period: { from: LocalDate.startOfMonth(on), to: LocalDate.endOfMonth(on) }, filters: { currency: ['BRL'] } }),
        expected: 16,
      },
    },
  });
}
