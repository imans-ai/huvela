import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { writeAccessLog } from '../../../kernel/audit';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { mayRead, structuralSite } from '../committee/records';
import { rule, tenant } from '../exposure/store';
import { safetyAccidentReport as reports, safetyOccurrence as occurrences } from '../occurrences/schema';
import { programmeAudit, programmeKind, programmeRules, PROGRAMME_MANAGE } from './duties';
import { configuredMetric } from './metric';
import { programmeEvidence, type SafetyMetricDefinition } from './ports';
import { safetyStatisticsPeriod as periods } from './schema';

type Hours = { hours: number; source: 'measured' } | { hours: number; source: 'entered'; basis: string };
type Rate = { state: 'available'; value: number } | { state: 'unavailable' };
interface Cell { key: string; occurrences: number; people: number }
export interface StatisticsSnapshot {
  total: Cell;
  byKind: Cell[];
  byConsequence: Cell[];
  byEnvironment: Cell[];
  definition: SafetyMetricDefinition;
  definitionVersion: string;
  exposure: Hours | null;
  frequency: Rate;
  severity: Rate;
  daysSinceLostTime: number | null;
}
interface Scope { establishmentId: Id }
interface Period { month: LocalDate }
const VIEW = 'huvela.safety.statistics_view';
const triaged = ['triaged', 'closed'] as const;

function range(month: LocalDate) {
  if (!LocalDate.is(month) || LocalDate.startOfMonth(month) !== month) rule('safety_statistics_month', 'invalid_input');
  return { from: month, to: LocalDate.endOfMonth(month) };
}

const rate = (numerator: number | null, hours: Hours | null, multiplier: number): Rate => numerator === null || !hours || hours.hours <= 0
  ? { state: 'unavailable' }
  : { state: 'available', value: numerator * multiplier / hours.hours };

async function snapshot(ctx: OperationContext, establishmentId: Id, legalEntityId: Id, month: LocalDate, entered?: { hours: number; basis: string }, cutover?: LocalDate, override?: SafetyMetricDefinition): Promise<StatisticsSnapshot> {
  const { from, to } = range(month);
  const pack = await programmeRules(ctx, legalEntityId, from);
  const configured = override ? undefined : await configuredMetric(ctx);
  const definition = override ?? configured?.definition ?? pack.metric;
  if (!Number.isFinite(definition.multiplier) || definition.multiplier <= 0 || !definition.key.trim()) rule('safety_metric_definition', 'invalid_input');
  const rows = await ctx.tx.select({ id: occurrences.id, kind: occurrences.kind, consequence: occurrences.consequence, parties: occurrences.parties, environmentId: occurrences.environmentId })
    .from(occurrences).where(and(tenant(ctx, occurrences), eq(occurrences.establishmentId, establishmentId), inArray(occurrences.state, [...triaged]), gte(occurrences.on, from), lte(occurrences.on, to)));
  const counts = (key: (row: typeof rows[number]) => string) => {
    const bins = new Map<string, Cell>();
    for (const row of rows) {
      const label = key(row);
      const cell = bins.get(label) ?? { key: label, occurrences: 0, people: 0 };
      cell.occurrences++;
      cell.people += row.parties.filter(party => party.injured).length;
      bins.set(label, cell);
    }
    return [...bins.values()].sort((a, b) => a.key.localeCompare(b.key));
  };
  const counted = rows.filter(row => definition.consequences.includes(row.consequence ?? '')
    && (definition.commuting || row.kind !== 'commuting_accident')
    && (definition.deaths || row.consequence !== 'fatal')
    && (definition.thirdParties || row.parties.some(party => party.injured && party.relationshipId)));
  const lostTime = counted.filter(row => row.consequence === 'lost_time' || row.consequence === 'permanent' || row.consequence === 'fatal');
  const ids = lostTime.map(row => row.id);
  const links = ids.length
    ? await ctx.tx.select({ occurrenceId: reports.occurrenceId, absenceId: reports.absenceId }).from(reports)
        .where(and(tenant(ctx, reports), inArray(reports.occurrenceId, ids)))
    : [];
  const linked = new Set(links.flatMap(row => row.absenceId ? [row.occurrenceId] : []));
  let daysLost: number | null = ids.every(id => linked.has(id)) ? 0 : null;
  const linkedAbsences = new Set(links.flatMap(row => row.absenceId ? [row.absenceId] : []));
  for (const absenceId of linkedAbsences) {
    if (daysLost === null) break;
    const days = await programmeEvidence().lostDays?.(ctx, { absenceId, from, to }) ?? null;
    daysLost = days === null ? null : daysLost + days;
  }
  let exposure: Hours | null = await programmeEvidence().exposureHours?.(ctx, { establishmentId, month }) ?? null;
  if (exposure && (!Number.isFinite(exposure.hours) || exposure.hours <= 0)) exposure = null;
  if (entered) {
    if (!Number.isFinite(entered.hours) || entered.hours <= 0 || !entered.basis.trim()) rule('safety_statistics_hours', 'invalid_input');
    exposure ??= { hours: entered.hours, source: 'entered', basis: entered.basis.trim() };
  }
  const [previous] = cutover && cutover <= to
    ? await ctx.tx.select({ on: occurrences.on }).from(occurrences)
        .where(and(tenant(ctx, occurrences), eq(occurrences.establishmentId, establishmentId), eq(occurrences.kind, 'accident'), eq(occurrences.consequence, 'lost_time'), inArray(occurrences.state, [...triaged]), gte(occurrences.on, cutover), lte(occurrences.on, to)))
        .orderBy(desc(occurrences.on)).limit(1)
    : [];
  return { total: counts(() => 'total')[0] ?? { key: 'total', occurrences: 0, people: 0 }, byKind: counts(row => row.kind ?? 'unknown'),
    byConsequence: counts(row => row.consequence ?? 'unknown'), byEnvironment: counts(row => row.environmentId ?? 'unknown'),
    definition, definitionVersion: override ? 'organization' : configured ? `organization:${configured.version}` : pack.version, exposure,
    frequency: rate(counted.length, exposure, definition.multiplier), severity: rate(daysLost, exposure, definition.multiplier),
    daysSinceLostTime: cutover && cutover <= to ? LocalDate.daysBetween(previous?.on ?? cutover, to) : null,
  };
}

async function latest(ctx: OperationContext, siteId: Id, month: LocalDate) {
  return (await ctx.tx.select().from(periods).where(and(tenant(ctx, periods), eq(periods.establishmentId, siteId), eq(periods.month, month))).orderBy(desc(periods.revision)).limit(1))[0];
}

export const closeStatisticsPeriod = defineCommand('safety.closeStatisticsPeriod', async (ctx, input: Scope & Period & { enteredHours?: { hours: number; basis: string }; correctionReason?: string; cutover?: LocalDate; definition?: SafetyMetricDefinition }) => {
  const site = await structuralSite(ctx, input.establishmentId, PROGRAMME_MANAGE);
  const { to } = range(input.month);
  const entity = await getLegalEntity(ctx, { id: site.legalEntityId });
  if (to >= today(ctx.clock, entity.timeZone) || (input.cutover && !LocalDate.is(input.cutover))) rule('safety_statistics_period_open');
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`safety.statistics:${ctx.organization.id}:${site.id}:${input.month}`}, 0))`);
  const old = await latest(ctx, site.id, input.month);
  const reason = input.correctionReason?.trim();
  if (old ? !reason : !!reason) rule('safety_statistics_correction');
  if (old) ctx.expectVersion(old.revision);
  const saved = await snapshot(ctx, site.id, site.legalEntityId, input.month, input.enteredHours, input.cutover, input.definition);
  const [row] = await ctx.tx.insert(periods).values({ organizationId: ctx.organization.id, establishmentId: site.id, month: input.month, revision: (old?.revision ?? 0) + 1, snapshot: saved, correctionReason: reason }).returning();
  await programmeAudit(ctx, site.legalEntityId, row!.id, old ? 'statistics_corrected' : 'statistics_closed', periods);
  return { id: row!.id, revision: row!.revision };
});

export const statistics = defineQuery('safety.statistics', async (ctx, input: { scope: Scope; period: Period; view: 'staff' | 'committee' }) => {
  const site = await getEstablishment(ctx, { id: input.scope.establishmentId });
  const { month } = input.period;
  range(month);
  if (input.view === 'staff') await structuralSite(ctx, site.id, VIEW);
  else if (input.view !== 'committee' || !(await mayRead(ctx, { establishmentId: site.id, legalEntityId: site.legalEntityId }))) rule('safety_statistics_scope', 'no_access');
  const stored = await latest(ctx, site.id, month);
  const value = stored?.snapshot ?? await snapshot(ctx, site.id, site.legalEntityId, month);
  await writeAccessLog(ctx, { allowedBy: { rule: 'safety.statistics_scope' }, access: 'read', dataClasses: ['employment'], subjects: { kind: programmeKind, ids: [site.id] }, logAllClasses: true });
  const { byConsequence, byEnvironment, exposure, ...common } = value;
  const details = input.view === 'staff'
    ? { byEnvironment, byConsequence: byConsequence.filter(cell => cell.occurrences >= 5 || ctx.can('huvela.safety.occurrences_manage')), exposure }
    : { exposure: exposure && { hours: exposure.hours, source: exposure.source } };
  return { ...common, ...details, establishmentId: site.id, month, revision: stored?.revision ?? null, corrected: !!stored?.correctionReason };
});

export const staffStatistics = defineQuery('safety.staffStatistics', (ctx, { establishmentId, month }: Scope & Period) =>
  statistics(ctx, { scope: { establishmentId }, period: { month }, view: 'staff' }));
