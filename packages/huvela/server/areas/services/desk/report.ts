import { and, asc, eq, gte, lt } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { isBusinessDay } from '../../../kernel/calendar';
import { belowMinimum } from '../../../kernel/disclosure';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { dataLocale } from '../offer/catalog';
import { servicesDeskService, servicesServiceVersion } from '../offer/schema';
import { isActive, requestClocks } from '../requests/clocks';
import { calendarForRequest } from '../requests/level-settings';
import { type RequestRow, servicesMessage, servicesMessageDelivery, servicesRating, servicesRequest } from '../requests/schema';
import { desksByIds } from './desks';
import { noPermission, refuse } from './errors';
import { SERVICES_HANDLE, deskKind } from './kinds';
import { type ReportFacts, servicesReportHistory } from './report-schema';

export const reportMeasures = ['volume', 'backlog', 'backlogAge', 'firstAnswer', 'timeToResolve', 'firstAnswerOnTime', 'resolutionOnTime', 'reopenRate', 'resolutionCodes', 'ratings'] as const;
export const reportDimensions = ['service', 'category', 'desk', 'origin', 'legalEntity'] as const;
export const reportInput = z.object({ measure: z.enum(reportMeasures), by: z.enum(reportDimensions), period: z.object({ from: LocalDate.schema, to: LocalDate.schema }) });
export type ReportInput = z.output<typeof reportInput>;

export interface ReportRow {
  readonly key: string;
  readonly label: string | null;
  readonly state: 'visible' | 'suppressed';
  readonly value: number | null;
  readonly p90?: number;
  readonly codes?: readonly { readonly code: string; readonly count: number }[];
}

async function businessDays(ctx: OperationContext, row: RequestRow, at: Instant | null): Promise<number | null> {
  if (!at) return null;
  const { calendar } = await calendarForRequest(ctx, row);
  const start = Instant.inZone(row.submittedAt, calendar.timeZone).date;
  const end = Instant.inZone(at, calendar.timeZone).date;
  let days = 0;
  for (let day = LocalDate.addDays(start, 1); day <= end; day = LocalDate.addDays(day, 1)) {
    const result = await isBusinessDay(ctx, { calendar, date: day, dayKind: 'labour' });
    if (result.status !== 'found') return null;
    if (result.business) days++;
  }
  return days;
}

export async function reportExcluded(ctx: OperationContext, row: RequestRow): Promise<boolean> {
  if (row.restricted || row.reportExcluded) return true;
  const [version] = await ctx.tx.select({ restricted: servicesServiceVersion.restricted }).from(servicesServiceVersion).where(and(
    eq(servicesServiceVersion.organizationId, ctx.organization.id), eq(servicesServiceVersion.id, row.intakeVersionId ?? row.serviceVersionId),
  ));
  return version?.restricted !== false;
}

async function factsOf(ctx: OperationContext, row: RequestRow, measure?: ReportInput['measure']): Promise<ReportFacts> {
  const org = ctx.organization.id;
  const delivery = servicesMessageDelivery;
  const message = servicesMessage;
  const [first] = measure === undefined || measure === 'firstAnswer' || measure === 'firstAnswerOnTime'
    ? await ctx.tx.select({ at: delivery.recordedAt }).from(delivery)
        .innerJoin(message, and(eq(message.organizationId, org), eq(message.id, delivery.messageId)))
        .where(and(eq(delivery.organizationId, org), eq(delivery.requestId, row.id), eq(delivery.outcome, 'delivered'), eq(message.kind, 'reply'), eq(message.authorKind, 'agent')))
        .orderBy(asc(delivery.recordedAt)).limit(1)
    : [];
  const [rating] = measure === undefined || measure === 'ratings'
    ? await ctx.tx.select({ value: servicesRating.value }).from(servicesRating).where(and(
        eq(servicesRating.organizationId, org), eq(servicesRating.requestId, row.id), eq(servicesRating.cycle, row.reopenCount),
      ))
    : [];
  const resolution = row.resolutionCode === 'duplicate' ? null : row.resolvedAt;
  async function onTime(at: Instant | null, target: 'firstResponse' | 'resolution') {
    if (!at) return null;
    const clocks = await requestClocks(ctx, row, undefined, at, target);
    const due = clocks?.[target];
    return clocks?.enabled && due ? Instant.inZone(at, clocks.calendar.timeZone).date <= due : null;
  }
  return {
    firstAnswer: measure === undefined || measure === 'firstAnswer' ? await businessDays(ctx, row, first?.at ?? null) : null,
    timeToResolve: measure === undefined || measure === 'timeToResolve' ? await businessDays(ctx, row, resolution) : null,
    firstAnswerOnTime: measure === undefined || measure === 'firstAnswerOnTime' ? await onTime(first?.at ?? null, 'firstResponse') : null,
    resolutionOnTime: measure === undefined || measure === 'resolutionOnTime' ? await onTime(resolution, 'resolution') : null,
    resolved: resolution !== null,
    reopened: row.reopenCount > 0,
    rating: rating ? rating.value === 'satisfied' : null,
    code: row.resolutionCode,
    origin: row.origin,
  };
}

export async function keepReportHistory(ctx: CommandContext, row: RequestRow) {
  if (await reportExcluded(ctx, row)) return;
  const [saved] = await ctx.tx.insert(servicesReportHistory).values({
    organizationId: ctx.organization.id, serviceId: row.serviceId, deskId: row.deskId, legalEntityId: row.legalEntityId,
    submittedAt: row.submittedAt, facts: await factsOf(ctx, row),
  }).returning({ id: servicesReportHistory.id });
  if (saved) await recordAuditEvent(ctx, { action: 'services.report.history_kept', subject: { kind: deskKind, id: row.deskId },
    changes: [{ table: servicesReportHistory, id: saved.id, fields: [servicesReportHistory.serviceId, servicesReportHistory.submittedAt] }] });
}

/** Request cohorts are selected by submission date (inclusive, UTC). Backlog is current. */
export const report = defineQuery('services.report', async (ctx, raw: ReportInput): Promise<{ readonly rows: readonly ReportRow[] }> => {
  const acrossDesks = ctx.can('huvela.services.report');
  const actor = !acrossDesks && ctx.can(SERVICES_HANDLE) ? (await accessContext(ctx)).personId : null;
  if (!acrossDesks && !actor) throw noPermission('huvela.services.report');
  const parsed = reportInput.safeParse(raw);
  if (!parsed.success || parsed.data.period.from > parsed.data.period.to || LocalDate.daysBetween(parsed.data.period.from, parsed.data.period.to) > 366) {
    throw refuse('invalid_input', 'report_period', ['period']);
  }
  const { period, by, measure } = parsed.data;
  const org = ctx.organization.id;
  const from = Instant.startOfDay(period.from, TimeZone.utc);
  const until = Instant.startOfDay(LocalDate.addDays(period.to, 1), TimeZone.utc);
  const live = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, org),
    eq(servicesRequest.restricted, false), eq(servicesRequest.reportExcluded, false), gte(servicesRequest.submittedAt, from), lt(servicesRequest.submittedAt, until)));
  const history = measure === 'backlog' || measure === 'backlogAge'
    ? []
    : await ctx.tx.select().from(servicesReportHistory).where(and(
        eq(servicesReportHistory.organizationId, org), gte(servicesReportHistory.submittedAt, from), lt(servicesReportHistory.submittedAt, until),
      ));
  const desks = await desksByIds(ctx, [...live, ...history].map(row => row.deskId));
  const serviceRows = await ctx.tx.select({ service: servicesDeskService }).from(servicesDeskService)
    .innerJoin(servicesServiceVersion, and(eq(servicesServiceVersion.organizationId, org), eq(servicesServiceVersion.id, servicesDeskService.currentVersionId), eq(servicesServiceVersion.restricted, false)))
    .where(eq(servicesDeskService.organizationId, org));
  const services = new Map(serviceRows.map(({ service }) => [service.id, service]));
  const groups = new Map<string, { label: string | null; values: (number | string)[] }>();
  for (const row of [...live, ...history]) {
    const desk = desks.get(row.deskId);
    if (!acrossDesks && (!actor || !desk?.leadPersonIds.includes(actor))) continue;
    if (!('facts' in row) && await reportExcluded(ctx, row)) continue;
    const service = services.get(row.serviceId);
    if (!service || !desk) continue;
    const origin = 'facts' in row ? row.facts.origin : row.origin;
    const key = { service: service.key, category: service.category, desk: desk.key, origin, legalEntity: row.legalEntityId }[by];
    let group = groups.get(key);
    if (!group) {
      const label = by === 'service'
        ? service.labels[dataLocale(ctx)] ?? service.labels['pt-br'] ?? null
        : by === 'desk' ? desk.name : by === 'legalEntity' ? (await getLegalEntity(ctx, { id: row.legalEntityId })).displayName : null;
      group = { label, values: [] };
      groups.set(key, group);
    }
    if (measure === 'volume') group.values.push(1);
    else if (measure === 'backlog' || measure === 'backlogAge') {
      if (!('facts' in row) && isActive(row)) group.values.push(measure === 'backlog'
        ? 1
        : LocalDate.daysBetween(
            Instant.inZone(row.submittedAt, TimeZone.utc).date, Instant.inZone(ctx.clock.now(), TimeZone.utc).date,
          ));
    }
    else {
      const facts = 'facts' in row ? row.facts : await factsOf(ctx, row, measure);
      const value = measure === 'ratings'
        ? facts.rating
        : measure === 'reopenRate'
          ? facts.resolved ? facts.reopened : null
          : measure === 'resolutionCodes' ? facts.code : facts[measure];
      if (value !== null) group.values.push(typeof value === 'boolean' ? Number(value) : value);
    }
  }
  return { rows: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, { label, values }]): ReportRow => {
    if (belowMinimum(values.length, 5)) return { key, label, state: 'suppressed', value: null };
    if (measure === 'resolutionCodes') {
      const codes = new Map<string, number>();
      for (const code of values.map(String)) codes.set(code, (codes.get(code) ?? 0) + 1);
      // Do not release the distribution if any component would expose a small outcome.
      if ([...codes.values()].some(count => belowMinimum(count, 5))) return { key, label, state: 'suppressed', value: null };
      return { key, label, state: 'visible', value: null, codes: [...codes].map(([code, count]) => ({ code, count })) };
    }
    const numbers = values.map(Number).sort((a, b) => a - b);
    if (measure === 'volume' || measure === 'backlog') return { key, label, state: 'visible', value: numbers.length };
    if (measure === 'firstAnswer' || measure === 'timeToResolve' || measure === 'backlogAge') {
      const middle = (numbers.length - 1) / 2;
      return { key, label, state: 'visible', value: (numbers[Math.floor(middle)]! + numbers[Math.ceil(middle)]!) / 2,
        ...(numbers.length >= 20 ? { p90: numbers[Math.ceil(numbers.length * 0.9) - 1]! } : {}) };
    }
    return { key, label, state: 'visible', value: numbers.reduce((sum, value) => sum + value, 0) / numbers.length };
  }) };
});
