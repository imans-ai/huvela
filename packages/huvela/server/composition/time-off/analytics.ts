import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, absenceReturnRecorded, absenceSegmentFacts, entitlementChanged, vacationLotFacts } from '../../areas/time-off';
import { type FactSourceRegistration, type Measure, type SourceColumn, bumpDataVersion, registerFactSource, registerMetric } from '../../kernel/analytics';
import { recordAuditEvent } from '../../kernel/audit';
import type { CommandContext } from '../../kernel/http';
import { subscribe } from '../../kernel/outbox';
import { LocalDate, TimeZone, today } from '../../kernel/time';

const copy = 'huvela.time_off.analytics';
const column = (role: SourceColumn['role'], type: SourceColumn['type'], dataClass: SourceColumn['dataClass'] = 'time'): SourceColumn => ({ role, type, dataClass });
const interval = { relationship: column('key', 'id', 'employment'), from: column('from', 'date'), to: column('to', 'date') };
const defaults = { version: 1, subject: 'relationship', restricted: 'excluded', supportsAsKnownAt: false } as const;
const onDay = (ctx: Parameters<typeof absenceSegmentFacts>[0]) => today(ctx.clock, TimeZone.utc);

const segments: FactSourceRegistration = {
  ...defaults,
  code: 'time-off.absence_segments',
  grain: 'interval',
  columns: {
    ...interval,
    category: { ...column('dimension', 'code', 'health_occupational'), labelKey: `${copy}.category` },
    day_part: { ...column('dimension', 'code'), labelKey: `${copy}.dayPart` },
    starts_at: { ...column('dimension', 'code'), labelKey: `${copy}.startsAt` },
    ends_at: { ...column('dimension', 'code'), labelKey: `${copy}.endsAt` },
    status: { ...column('dimension', 'code'), labelKey: `${copy}.status` },
  },
  closedThrough: async ctx => LocalDate.addDays(onDay(ctx), -1),
  cachePin: async ctx => onDay(ctx),
  coverage: async () => ({ completeSince: null, notes: [`${copy}.currentSegments`] }),
  excludesKey: `${copy}.currentSegments`,
  rows: (ctx, { relationshipIds, period }) => absenceSegmentFacts(ctx, { relationshipIds, ...period }),
};

const vacation: FactSourceRegistration = {
  ...segments,
  code: 'time-off.vacation_days',
  columns: { ...interval, phase: { ...column('dimension', 'code'), labelKey: `${copy}.phase` } },
  excludesKey: `${copy}.wholeVacationDays`,
  coverage: async () => ({ completeSince: null, notes: [`${copy}.wholeVacationDays`] }),
  async rows(ctx, { relationshipIds, period }) {
    const date = onDay(ctx);
    return (await absenceSegmentFacts(ctx, { relationshipIds, ...period })).flatMap(({ relationship, from, to, category, day_part: dayPart, status }) => {
      if (category !== 'vacation' || dayPart !== 'full' || status !== 'settled') return [];
      return [
        ...(from < date ? [{ relationship, from, to: LocalDate.min(to, LocalDate.addDays(date, -1)), phase: 'taken' }] : []),
        ...(to >= date ? [{ relationship, from: LocalDate.max(from, date), to, phase: 'scheduled' }] : []),
      ];
    });
  },
};

const balances: FactSourceRegistration = {
  ...defaults,
  code: 'time-off.vacation_lots',
  grain: 'interval',
  columns: { ...interval, available_lots: column('quantity', 'number'), at_risk_lots: column('quantity', 'number') },
  closedThrough: async ctx => onDay(ctx),
  cachePin: async ctx => onDay(ctx),
  coverage: async () => ({ completeSince: null, notes: [`${copy}.statutoryLots`] }),
  excludesKey: `${copy}.statutoryLots`,
  async rows(ctx, { relationshipIds, period }) {
    const rows = [];
    for (let month = LocalDate.startOfMonth(period.from); month <= period.to; month = LocalDate.addMonths(month, 1)) {
      const on = LocalDate.min(LocalDate.endOfMonth(month), period.to);
      if (on <= onDay(ctx)) rows.push(...await vacationLotFacts(ctx, { relationshipIds, on }));
    }
    return rows;
  },
};

function metric(code: string, source: FactSourceRegistration, of: Omit<Measure, 'source'>, expected: number): void {
  const stock = of.window === 'reference_date';
  const dimensions = ['legal_entity', 'establishment', 'unit'];
  registerMetric({ code: `time-off.${code}`, labelKey: `${copy}.${code}.label`, definition: {
    version: 1, change: 'compatible', changelogKey: `${copy}.initial`, formulaKey: `${copy}.${code}.formula`,
    aggregation: 'sum', unit: stock ? 'count' : 'days', of: { ...of, source: source.code }, additivity: stock ? 'semi_additive_time' : 'additive',
    dimensions, filters: dimensions, tier: 'sensitive', capability: 'huvela.time_off.view', zeroDenominator: 'not_applicable',
    exclusionsKey: source.excludesKey, drill: null,
    fixture: { query: on => ({ period: { from: stock ? on : LocalDate.addDays(on, -30), to: stock ? on : LocalDate.addDays(on, 30) }, granularity: 'total' }), expected },
  } });
}

export function register(): void {
  for (const source of [segments, vacation, balances]) registerFactSource(source);
  metric('vacation_balances', balances, { window: 'reference_date', kind: 'sum', column: 'available_lots' }, 1);
  metric('vacation_at_risk', balances, { window: 'reference_date', kind: 'sum', column: 'at_risk_lots' }, 1);
  metric('vacation_days_taken', vacation, { window: 'exposure', kind: 'exposure', where: { phase: ['taken'] } }, 2);
  metric('vacation_days_scheduled', vacation, { window: 'exposure', kind: 'exposure', where: { phase: ['scheduled'] } }, 3);
  const invalidate = async (ctx: CommandContext, event: { subject: { kind: string; id: Parameters<typeof recordAuditEvent>[1]['subject']['id'] } }) => {
    await bumpDataVersion(ctx, { sources: [segments.code, vacation.code, balances.code] });
    await recordAuditEvent(ctx, { action: 'time-off.analytics.invalidated', subject: event.subject });
  };
  for (const event of [absenceRecorded, absenceChanged, absenceCorrected, absenceCancelled, absenceReturnRecorded]) {
    subscribe(event, { name: 'time-off.analytics', handle: invalidate });
  }
  subscribe(entitlementChanged, { name: 'time-off.analytics', handle: invalidate });
}
