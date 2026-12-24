/** Workforce facts and their open-tier Metric Definitions (ADR 0162). */
import { and, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { CHAIN_SUCCESSIONS, type PopulationSpineRow, populationSpine, spine } from '../../areas/people';
import { peopleReportingEdge } from '../../areas/people/management/schema';
import { peopleMovement, peopleRelationship } from '../../areas/people/relationships/core/schema';
import { readAggregate } from '../../kernel/access';
import { type FactRow, type FactSourceRegistration, type Measure, type MetricDefinition, type SourceColumn, registerFactSource, registerMetric } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { LocalDate } from '../../kernel/time';

const copy = 'huvela.insights.catalogue.metrics';
const stock = 'people.workforce_intervals';
const terms = 'people.workforce_fte';
const flow = 'people.workforce_events';
const mobility = 'people.workforce_mobility';
const reporting = 'people.workforce_reporting';
const separation = 'separation_class';

function column(role: SourceColumn['role'], type: SourceColumn['type']): SourceColumn {
  return { role, type, dataClass: 'employment' };
}

function source(code: string, grain: FactSourceRegistration['grain'], columns: FactSourceRegistration['columns'], rows: FactSourceRegistration['rows'], supportsAsKnownAt = true): FactSourceRegistration {
  return {
    code,
    version: 1,
    grain,
    subject: 'relationship',
    columns: { relationship: column('key', 'id'), ...columns },
    restricted: 'counts_in_open_tier',
    supportsAsKnownAt,
    closedThrough: populationSpine.closedThrough,
    coverage: populationSpine.coverage,
    excludesKey: null,
    rows,
  };
}

const dates = { from: column('from', 'date'), to: column('to', 'date') };
const intervals = source(stock, 'interval', dates, async (ctx, input) => (
  (await spine(ctx, input)).map(row => ({ relationship: row.relationshipId, from: row.from, to: row.to }))
));

const fte = source(terms, 'interval', { ...dates, fte: column('quantity', 'decimal') }, async (ctx, input) => (
  (await spine(ctx, input)).flatMap(row => row.fullTimeEquivalent === null ? [] : [{ relationship: row.relationshipId, from: row.from, to: row.to, fte: row.fullTimeEquivalent }])
));

/** Starts use their first active day, exits and outbound transfers use their last active day. */
const events = source(flow, 'event', {
  date: column('date', 'date'), event: column('dimension', 'code'),
  separation_class: { ...column('dimension', 'code'), guarded: 'organization_only', labelKey: 'huvela.insights.catalogue.separation_class' },
}, async (ctx, input) => {
  const byClass = input.dimensions.includes(separation) || separation in input.filters;
  const rows = await spine(ctx, input);
  const ended = rows.filter(row => row.ending !== null);
  // A transfer is not an exit even when the destination is outside the viewer's scope.
  const transfers = ended.length === 0
    ? []
    : await ctx.tx.select({ predecessor: peopleRelationship.predecessorRelationshipId })
        .from(peopleRelationship)
        .where(and(
          eq(peopleRelationship.organizationId, ctx.organization.id),
          eq(peopleRelationship.recordState, 'confirmed'),
          eq(peopleRelationship.successionKind, 'group_transfer'),
          inArray(peopleRelationship.predecessorRelationshipId, ended.map(row => row.relationshipId)),
        ));
  const transferred = new Set(transfers.map(row => row.predecessor));
  const facts: FactRow[] = [];
  for (const row of rows) {
    const succession = row.values.succession_kind;
    if (row.from === row.relationshipStart) {
      if (succession === null || succession === 'rehire') facts.push({ relationship: row.relationshipId, date: row.from, event: 'hire', separation_class: null });
      if (succession === 'group_transfer') facts.push({ relationship: row.relationshipId, date: row.from, event: 'transfer_in', separation_class: null });
    }
    if (row.ending && transferred.has(row.relationshipId)) facts.push({ relationship: row.relationshipId, date: row.ending.lastDay, event: 'transfer_out', separation_class: null });
    if (row.ending && !row.ending.chained && row.values.counts_as_headcount === 'true') {
      facts.push({ relationship: row.relationshipId, date: row.ending.lastDay, event: 'exit', separation_class: byClass ? row.ending.separationClass : null });
    }
  }
  return facts;
}, false); // Confirmation and succession metadata are not versioned as known at an instant.

const moves = source(mobility, 'event', { date: column('date', 'date'), movement: column('dimension', 'code') }, async (ctx, input) => {
  if (input.relationshipIds.length === 0) return [];
  const from = LocalDate.addDays(input.period.from, -1);
  const histories = byRelationship(await spine(ctx, { relationshipIds: input.relationshipIds, period: { from, to: input.period.to } }));
  const rows = await ctx.tx.select({
    relationship: peopleMovement.relationshipId,
    date: peopleMovement.effectiveDate,
    reason: peopleMovement.reasonCode,
    type: peopleMovement.type,
  }).from(peopleMovement).where(and(
    eq(peopleMovement.organizationId, ctx.organization.id),
    eq(peopleMovement.state, 'applied'),
    isNull(peopleMovement.correctsMovementId),
    inArray(peopleMovement.relationshipId, [...input.relationshipIds]),
    inArray(peopleMovement.type, ['job_change', 'transfer']),
    gte(peopleMovement.effectiveDate, input.period.from),
    lte(peopleMovement.effectiveDate, input.period.to),
  ));

  const facts = rows.flatMap(({ relationship, date, reason, type }) => {
    if (reason === 'reorganization' || reason === 'merit' || reason === 'adjustment') return [];
    if (type === 'job_change' && (reason === 'promotion' || reason === 'lateral' || reason === 'demotion')) return [{ relationship, date, movement: reason }];
    if (type !== 'transfer') return [];
    const facts = histories.get(relationship) ?? [];
    const before = onDay(facts, LocalDate.addDays(date, -1));
    const after = onDay(facts, date);
    return before && after && (before.unitId !== after.unitId || before.establishmentId !== after.establishmentId)
      ? [{ relationship, date, movement: 'transfer' }]
      : [];
  });
  if (input.scope.kind === 'organization') {
    for (const [relationship, intervals] of histories) {
      const first = intervals.find(row => row.from === row.relationshipStart);
      if (first?.values.succession_kind === 'group_transfer' && first.from >= input.period.from) facts.push({ relationship, date: first.from, movement: 'group_transfer' });
    }
  }
  return facts;
}, false);

function byRelationship(rows: readonly PopulationSpineRow[]) {
  const indexed = new Map<string, PopulationSpineRow[]>();
  for (const row of rows) {
    const existing = indexed.get(row.relationshipId);
    if (existing) existing.push(row);
    else indexed.set(row.relationshipId, [row]);
  }
  return indexed;
}

const onDay = (rows: readonly PopulationSpineRow[], on: LocalDate) => rows.find(row => row.from <= on && (row.to === null || row.to >= on));

function retention(code: string, anniversary: (start: LocalDate) => LocalDate) {
  const definition = source(code, 'event', { date: column('date', 'date'), retained: column('quantity', 'number') }, async (ctx, input) => {
    if (input.relationshipIds.length === 0) return [];
    const observedThrough = await populationSpine.closedThrough(ctx, input.scope);
    if (!observedThrough || observedThrough < input.period.from) return [];
    // Fetch successor intervals only after access has covered their relationships. The evaluator
    // reads the original hire on its date even if the relationship is no longer active at maturity.
    const successors = await ctx.tx.select({ id: peopleRelationship.id, predecessor: peopleRelationship.predecessorRelationshipId })
      .from(peopleRelationship).where(and(
        eq(peopleRelationship.organizationId, ctx.organization.id),
        eq(peopleRelationship.recordState, 'confirmed'),
        lte(peopleRelationship.startDate, observedThrough),
        inArray(peopleRelationship.successionKind, [...CHAIN_SUCCESSIONS]),
      ));
    const links = new Map(successors.map(row => [row.predecessor, row.id]));
    const allowed = new Set(input.relationshipIds);
    const period = { from: input.period.from, to: observedThrough };
    if (successors.length > 0) {
      const authorization = input.workforceBaseline
        ? await spine(ctx, { period, relationshipIds: successors.map(row => row.id) })
        : (await readAggregate(ctx, {
            capability: 'huvela.insights.view', classes: ['employment'],
            subject: populationSpine.subject, subjectKind: populationSpine.subjectKind,
            describe: { purpose: 'workforce_retention' },
            query: ({ where }) => populationSpine.rows(ctx, { where, period, asKnownAt: null }),
          })).value;
      const reachable = new Set(authorization.map(row => row.relationshipId));
      for (const original of input.relationshipIds) {
        let successor = links.get(original);
        const visited = new Set([original]);
        while (successor && !visited.has(successor) && reachable.has(successor)) {
          visited.add(successor);
          allowed.add(successor);
          successor = links.get(successor);
        }
      }
    }
    const byId = byRelationship(await spine(ctx, { relationshipIds: [...allowed], period }));
    const facts: FactRow[] = [];
    for (const relationship of input.relationshipIds) {
      const intervals = byId.get(relationship) ?? [];
      const first = intervals.find(row => row.relationshipStart === row.from);
      if (!first || (first.values.succession_kind !== null && first.values.succession_kind !== 'rehire')) continue;
      // The whole calendar-month cohort matures together; bucket it by the hire date.
      if (first.from < input.period.from || first.from > input.period.to || anniversary(LocalDate.endOfMonth(first.from)) > observedThrough) continue;
      const target = anniversary(first.from);
      let cursor = first.from;
      let current = first.relationshipId;
      let kept = false;
      let known = true;
      while (cursor <= target) {
        const interval = onDay(byId.get(current) ?? [], cursor);
        if (!interval) break;
        if (interval.to === null || interval.to >= target) {
          kept = true;
          break;
        }
        cursor = LocalDate.addDays(interval.to, 1);
        if (onDay(byId.get(current) ?? [], cursor)) continue;
        const next = links.get(current);
        if (!next) break;
        if (!allowed.has(next)) {
          known = false;
          break;
        }
        current = next;
      }
      if (known) facts.push({ relationship, date: first.from, retained: kept ? 1 : 0 });
    }
    return facts;
  }, false);
  return { ...definition, cachePin: populationSpine.closedThrough };
}

const retention90 = retention('people.workforce_retention_90d', start => LocalDate.addDays(start, 90));
const retention12 = retention('people.workforce_retention_12m', start => LocalDate.addMonths(start, 12));

/** Interval facts for the induced reporting graph of the authorized scope. */
const graph = source(reporting, 'interval', {
  ...dates, reports: column('quantity', 'number'), depth: column('quantity', 'number'),
  has_reports: column('dimension', 'boolean'), span_size: { ...column('dimension', 'number'), labelKey: 'huvela.insights.catalogue.span_size' },
}, async (ctx, input) => {
  if (input.relationshipIds.length === 0) return [];
  const rows = await spine(ctx, input);
  const edges = await ctx.tx.select({
    report: peopleReportingEdge.reportRelationshipId, manager: peopleReportingEdge.managerRelationshipId,
    from: peopleReportingEdge.validFrom, to: peopleReportingEdge.validTo,
  }).from(peopleReportingEdge).where(and(
    eq(peopleReportingEdge.organizationId, ctx.organization.id),
    inArray(peopleReportingEdge.reportRelationshipId, [...input.relationshipIds]),
    lte(peopleReportingEdge.validFrom, input.period.to),
    or(isNull(peopleReportingEdge.validTo), gt(peopleReportingEdge.validTo, input.period.from)),
  ));
  const starts = new Set([input.period.from]);
  const add = (date: LocalDate) => {
    if (date > input.period.from && date <= input.period.to) starts.add(date);
  };
  for (const row of rows) {
    add(row.from);
    if (row.to) add(LocalDate.addDays(row.to, 1));
  }
  for (const edge of edges) {
    add(edge.from);
    if (edge.to) add(edge.to);
  }
  const changes = [...starts].sort();
  const facts: FactRow[] = [];
  for (const [index, from] of changes.entries()) {
    const next = changes[index + 1];
    const to = next ? LocalDate.addDays(next, -1) : input.period.to;
    const active = new Set(rows.filter(row => row.from <= from && (row.to === null || row.to >= from)).map(row => row.relationshipId));
    const parents = new Map<string, string>();
    const spans = new Map<string, number>();
    for (const edge of edges) {
      if (!edge.manager || !active.has(edge.manager) || !active.has(edge.report) || edge.from > from || (edge.to && edge.to <= from)) continue;
      parents.set(edge.report, edge.manager);
      spans.set(edge.manager, (spans.get(edge.manager) ?? 0) + 1);
    }
    for (const relationship of active) {
      const seen = new Set<string>();
      let link: string | undefined = relationship;
      while (link && !seen.has(link)) {
        seen.add(link);
        link = parents.get(link);
      }
      if (link) throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.insights.boards.reporting_cycle' });
      const reports = spans.get(relationship) ?? 0;
      facts.push({ relationship, from, to, reports, depth: seen.size, has_reports: reports > 0, span_size: reports });
    }
  }
  return facts;
}, false);

const headcountOnly = { counts_as_headcount: ['true'] };
const active: Measure = { source: stock, window: 'reference_date', kind: 'rows' };
const exposure: Measure = { source: stock, window: 'exposure', kind: 'exposure', where: headcountOnly };
const event = (code: string): Measure => ({ source: flow, window: 'in_period', kind: 'rows', where: { event: [code] } });
const stockOn = (on: LocalDate) => ({ period: { from: on, to: on } });
const aroundTransfer = (on: LocalDate) => {
  const transfer = LocalDate.addMonths(on, -12);
  return { period: { from: LocalDate.addDays(transfer, -1), to: transfer } };
};
const recentHire = (on: LocalDate) => stockOn(LocalDate.addDays(on, -35));
const dimensions = ['legal_entity', 'establishment', 'unit', 'kind', 'worker_category', 'contract_type', 'arrangement', 'counts_as_headcount'];

function metric(name: string, parts: Pick<MetricDefinition, 'aggregation' | 'unit' | 'additivity' | 'of' | 'numerator' | 'denominator' | 'scale' | 'requiredDimensions' | 'exclusionsKey'>, expected: number, query = stockOn, breakdowns: readonly string[] = dimensions) {
  registerMetric({
    code: `people.${name}`,
    labelKey: `${copy}.${name}.title`,
    definition: {
      ...parts,
      version: 1,
      change: 'compatible',
      changelogKey: 'huvela.insights.catalogue.initial_definition',
      formulaKey: `${copy}.${name}.formula`,
      dimensions: breakdowns,
      filters: breakdowns,
      tier: 'open',
      zeroDenominator: 'not_applicable',
      fixture: { expected, query },
    },
  });
}

export const workforceMetricNames = [
  'headcount', 'workforce', 'persons', 'fte', 'average_headcount', 'hires', 'exits', 'turnover_rate', 'transfers_out', 'transfers_in',
  'new_hire_retention_90d', 'new_hire_retention_12m', 'span_of_control', 'management_layers', 'internal_mobility_rate', 'promotion_rate',
] as const;

export function registerWorkforceAnalytics(): void {
  for (const fact of [intervals, fte, events, moves, retention90, retention12, graph]) registerFactSource(fact);
  // The cast includes two concurrent relationships for one Person and five non-headcount links.
  metric('headcount', { aggregation: 'count', unit: 'count', additivity: 'semi_additive_time', of: { ...active, where: headcountOnly } }, 58);
  metric('workforce', { aggregation: 'count', unit: 'count', additivity: 'semi_additive_time', of: active, requiredDimensions: ['kind'] }, 63);
  metric('persons', { aggregation: 'count_distinct', unit: 'count', additivity: 'non_additive', of: { ...active, distinct: 'person' } }, 62);
  // The cast supplies no explicit contract FTE; it must not be inferred from employment kind.
  metric('fte', {
    aggregation: 'sum', unit: 'fte', additivity: 'semi_additive_time',
    of: { ...active, source: terms, kind: 'sum', column: 'fte', where: headcountOnly },
    exclusionsKey: 'huvela.insights.catalogue.fte_exclusions',
  }, 0);
  metric('hires', { aggregation: 'count', unit: 'count', additivity: 'additive', of: event('hire') }, 1, recentHire);
  metric('average_headcount', { aggregation: 'average_over_days', unit: 'count', additivity: 'non_additive', of: exposure }, 58);
  const exitDimensions = [...dimensions, separation];
  metric('exits', { aggregation: 'count', unit: 'count', additivity: 'additive', of: event('exit') }, 0, aroundTransfer, exitDimensions);
  metric('turnover_rate', { aggregation: 'rate_over_exposure', unit: 'percent', additivity: 'non_additive', numerator: event('exit'), denominator: exposure, scale: 100 }, 0, aroundTransfer, exitDimensions);
  metric('transfers_out', { aggregation: 'count', unit: 'count', additivity: 'additive', of: event('transfer_out') }, 1, aroundTransfer);
  metric('transfers_in', { aggregation: 'count', unit: 'count', additivity: 'additive', of: event('transfer_in') }, 1, aroundTransfer);
  metric('promotion_rate', {
    aggregation: 'rate_over_exposure', unit: 'percent', additivity: 'non_additive',
    numerator: { source: mobility, window: 'in_period', kind: 'rows', where: { movement: ['promotion'] } },
    denominator: exposure, scale: 100,
  }, 0, aroundTransfer);
  metric('internal_mobility_rate', {
    aggregation: 'rate_over_exposure', unit: 'percent', additivity: 'non_additive',
    numerator: { source: mobility, window: 'in_period', kind: 'rows' },
    denominator: exposure, scale: 100,
  }, 100 / 54, aroundTransfer);

  const matured = (on: LocalDate) => {
    const date = LocalDate.addMonths(on, -16);
    return { period: { from: LocalDate.startOfMonth(date), to: LocalDate.endOfMonth(date) } };
  };
  for (const [name, fact] of [['new_hire_retention_90d', retention90], ['new_hire_retention_12m', retention12]] as const) {
    const of: Measure = { source: fact.code, window: 'in_period', kind: 'rows' };
    metric(name, {
      aggregation: 'ratio', unit: 'percent', additivity: 'non_additive', scale: 100,
      numerator: { ...of, kind: 'sum', column: 'retained' }, denominator: of,
    }, 100, matured);
  }
  metric('span_of_control', {
    aggregation: 'median', unit: 'count', additivity: 'non_additive',
    of: { source: reporting, window: 'reference_date', kind: 'sum', column: 'reports', where: { has_reports: ['true'] } },
  }, 3, stockOn, ['span_size']);
  metric('management_layers', {
    aggregation: 'maximum', unit: 'count', additivity: 'non_additive',
    of: { source: reporting, window: 'reference_date', kind: 'sum', column: 'depth' },
  }, 5, stockOn, []);
}
