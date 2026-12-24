import { CLOSED_PERIOD_IMPORT_KIND, CLOSED_PERIOD_SOURCE, bankPosition, closedPeriodCoverage, closedPeriodFacts, closedPeriodResultsSheet, closedPeriodThrough, worktimeToday } from '../../areas/worktime';
import { type FactSourceRegistration, type Measure, type SourceColumn, registerFactSource, registerMetric } from '../../kernel/analytics';
import { registerSheet } from '../../kernel/import';
import { subjectKinds } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';

const copy = 'huvela.worktime.analytics';
const column = (role: SourceColumn['role'], type: SourceColumn['type']): SourceColumn => ({ role, type, dataClass: role === 'key' ? 'employment' : 'time' });
const intervalColumns = { relationship: column('key', 'id'), from: column('from', 'date'), to: column('to', 'date') };
const durations = {
  scheduled_seconds: 'scheduled_hours', worked_seconds: 'worked_hours', deficit_seconds: 'deficit_hours', late_seconds: 'late_hours',
  overtime_band_1: 'overtime_band_1_hours', overtime_band_2: 'overtime_band_2_hours', overtime_rest_day: 'overtime_rest_day_hours', overtime_holiday: 'overtime_holiday_hours',
} as const;
const defaults = { version: 1, subject: 'relationship', restricted: 'excluded', supportsAsKnownAt: false } as const;

const results: FactSourceRegistration = {
  ...defaults,
  code: CLOSED_PERIOD_SOURCE,
  grain: 'period',
  columns: {
    ...intervalColumns,
    origin: { ...column('dimension', 'code'), labelKey: `${copy}.origin` },
    schedule_known: { ...column('dimension', 'code'), labelKey: `${copy}.scheduleKnown` },
    ...Object.fromEntries([...Object.keys(durations), ...Object.values(durations)].map(key => [key, column('quantity', 'decimal')])),
  },
  closedThrough: closedPeriodThrough,
  coverage: (ctx, scope, period) => closedPeriodCoverage(ctx, { scope, period }),
  excludesKey: `${copy}.onlyClosed`,
  async rows(ctx, { relationshipIds, period }) {
    return (await closedPeriodFacts(ctx, { relationshipIds, period })).map(row => ({
      ...row,
      schedule_known: row.scheduled_seconds === null ? 'unknown' : 'known',
      ...Object.fromEntries(Object.entries(durations).map(([seconds, hours]) => {
        const value = row[seconds as keyof typeof durations];
        // The pipeline reads the quantity before its fixed filter runs. The unknown
        // schedule is excluded by that filter; the raw seconds still distinguish it from zero.
        return [hours, (value ?? 0) / 3600];
      })),
    }));
  },
};

const bank: FactSourceRegistration = {
  ...defaults,
  code: 'worktime.hour_bank',
  grain: 'interval',
  columns: { ...intervalColumns, balance_hours: column('quantity', 'decimal'), expiring_lots: column('quantity', 'number') },
  closedThrough: async ctx => worktimeToday(ctx),
  cachePin: async ctx => worktimeToday(ctx),
  coverage: async () => ({ completeSince: null, notes: [`${copy}.postedBank`] }),
  excludesKey: `${copy}.postedBank`,
  async rows(ctx, { relationshipIds, period }) {
    const out = [];
    for (let month = LocalDate.startOfMonth(period.from); month <= period.to; month = LocalDate.addMonths(month, 1)) {
      const date = LocalDate.min(LocalDate.endOfMonth(month), period.to);
      if (date > worktimeToday(ctx)) continue;
      for (const relationship of relationshipIds) {
        const { posted, enrolment } = await bankPosition(ctx, { relationshipId: relationship, date });
        if (!enrolment && posted.balanceSeconds === 0 && posted.lots.length === 0) continue;
        const through = LocalDate.addDays(date, 30);
        const expiring = posted.lots.filter(lot => lot.remainingSeconds > 0 && lot.expiresOn >= date && lot.expiresOn <= through).length;
        out.push({ relationship, from: date, to: date, balance_hours: posted.balanceSeconds / 3600, expiring_lots: expiring });
      }
    }
    return out;
  },
};

function metric(code: string, of: Measure, unit: 'hours' | 'count', expected: number): void {
  const stock = of.window === 'reference_date';
  const dimensions = ['legal_entity', 'establishment', 'unit', ...(!stock ? ['origin'] : [])];
  registerMetric({ code: `worktime.${code}`, labelKey: `${copy}.${code}.label`, definition: {
    version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.${code}.formula`,
    aggregation: 'sum', unit, of, additivity: stock ? 'semi_additive_time' : 'additive',
    dimensions, filters: dimensions, tier: 'sensitive', capability: 'huvela.time.view', zeroDenominator: 'not_applicable',
    exclusionsKey: stock ? bank.excludesKey : results.excludesKey, drill: null,
    fixture: { query: (on) => {
      const end = stock ? on : LocalDate.addDays(LocalDate.startOfMonth(on), -1);
      return { period: { from: stock ? end : LocalDate.startOfMonth(end), to: end }, granularity: 'total' };
    }, expected },
  } });
}

export function register(): void {
  subjectKinds.register(CLOSED_PERIOD_IMPORT_KIND, 'worktime');
  registerSheet(closedPeriodResultsSheet);
  registerFactSource(results);
  registerFactSource(bank);
  const expected: Readonly<Record<string, number>> = { scheduled_hours: 160, worked_hours: 150, deficit_hours: 10, late_hours: 1, overtime_band_1_hours: 2 };
  for (const code of Object.values(durations)) {
    metric(code, { source: results.code, window: 'in_period', kind: 'sum', column: code,
      ...(code === 'scheduled_hours' ? { where: { schedule_known: ['known'] } } : {}) }, 'hours', expected[code] ?? 0);
  }
  metric('bank_balance', { source: bank.code, window: 'reference_date', kind: 'sum', column: 'balance_hours' }, 'hours', 0);
  metric('bank_lots_expiring', { source: bank.code, window: 'reference_date', kind: 'sum', column: 'expiring_lots' }, 'count', 0);
}
