import { and, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import { ANALYTICS_CAPABILITY, type SourceCoverage, type StandardScope } from '../../../kernel/analytics';
import { defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { worktimeTimeSheet as sheets } from '../closing/schema';
import { worktimeDayResult as days, worktimeImportedPeriodResult as imports } from './schema';

const copy = 'huvela.worktime.analytics';
interface Period { readonly from: LocalDate; readonly to: LocalDate }

function quantities(q: Readonly<Record<string, number>>, native: boolean) {
  return {
    worked_seconds: q[native ? 'worked' : 'worked_seconds'] ?? 0,
    deficit_seconds: q[native ? 'deficit' : 'deficit_seconds'] ?? 0,
    late_seconds: q[native ? 'late' : 'late_seconds'] ?? 0,
    overtime_band_1: q.overtime_band_1 ?? 0,
    overtime_band_2: q.overtime_band_2 ?? 0,
    overtime_rest_day: q.overtime_rest_day ?? 0,
    overtime_holiday: q.overtime_holiday ?? 0,
  };
}

/** Only for a caller that already resolved aggregate access and the relationships in scope. */
export const closedPeriodFacts = defineQuery('worktime.closedPeriodFacts', async (ctx, { relationshipIds, period }: { relationshipIds: readonly Id[]; period: Period }) => {
  if (!relationshipIds.length) return [];
  const native = await ctx.tx.select({ id: sheets.id, relationship: sheets.relationshipId, from: sheets.startsOn, to: sheets.endsOn, state: sheets.state, frozen: sheets.frozen })
    .from(sheets).where(and(eq(sheets.organizationId, ctx.organization.id), inArray(sheets.relationshipId, relationshipIds), eq(sheets.isCurrent, true), ne(sheets.state, 'discarded'),
      lte(sheets.startsOn, period.to), gte(sheets.endsOn, period.from)));
  const closed = native.filter(sheet => sheet.state === 'closed' && sheet.frozen !== null);
  const ids = closed.flatMap(sheet => sheet.frozen?.dayResultIds ?? []);
  const dayRows = ids.length
    ? await ctx.tx.select({ id: days.id, content: days.content }).from(days)
        .where(and(eq(days.organizationId, ctx.organization.id), inArray(days.id, ids)))
    : [];
  const scheduled = new Map(dayRows.map(day => [day.id as string, day.content.scheduledSeconds ?? null]));
  const live = closed.flatMap((sheet) => {
    if (!sheet.frozen) return [];
    const seconds = sheet.frozen.dayResultIds.map(id => scheduled.get(id) ?? null);
    return [{ relationship: sheet.relationship, from: sheet.from, to: sheet.to, origin: 'native',
      scheduled_seconds: seconds.length && seconds.every(value => value !== null) ? seconds.reduce((sum, value) => sum + value, 0) : null,
      ...quantities(sheet.frozen.periodQuantities, true) }];
  });
  const historical = await ctx.tx.select().from(imports).where(and(eq(imports.organizationId, ctx.organization.id), inArray(imports.relationshipId, relationshipIds),
    lte(imports.month, period.to), gte(imports.month, LocalDate.startOfMonth(period.from))));
  const byRelationship = new Map<Id, Period[]>();
  for (const sheet of native) {
    const ranges = byRelationship.get(sheet.relationship) ?? [];
    ranges.push(sheet);
    byRelationship.set(sheet.relationship, ranges);
  }
  return [...live, ...historical.flatMap((row) => {
    const to = LocalDate.endOfMonth(row.month);
    if (byRelationship.get(row.relationshipId)?.some(sheet => sheet.from <= to && sheet.to >= row.month)) return [];
    return [{ relationship: row.relationshipId, from: row.month, to, origin: 'imported', scheduled_seconds: row.quantities.scheduled_seconds ?? null, ...quantities(row.quantities, false) }];
  })];
});

/** Scope-level metadata must not reveal dates from sheets outside the viewer's reach. */
async function coverageScope(ctx: Parameters<typeof covers>[0], scope: StandardScope): Promise<boolean> {
  if (scope.kind === 'unit' || scope.kind === 'establishment') return false;
  return covers(ctx, { capability: ANALYTICS_CAPABILITY, classes: ['employment', 'time'], scope: scope.kind === 'legal_entity' ? { legalEntityIds: [Id.parse(scope.id)] } : {} });
}

export const closedPeriodThrough = defineQuery('worktime.closedPeriodThrough', async (ctx, scope: StandardScope): Promise<LocalDate | null> => {
  if (!await coverageScope(ctx, scope)) return null;
  const entity = scope.kind === 'legal_entity' ? Id.parse(scope.id) : null;
  const native = await ctx.tx.select({ from: sheets.startsOn, to: sheets.endsOn, state: sheets.state }).from(sheets)
    .where(and(eq(sheets.organizationId, ctx.organization.id), eq(sheets.isCurrent, true), ne(sheets.state, 'discarded'), entity ? eq(sheets.legalEntityId, entity) : undefined));
  const historical = await ctx.tx.select({ month: imports.month }).from(imports)
    .where(and(eq(imports.organizationId, ctx.organization.id), entity ? eq(imports.legalEntityId, entity) : undefined))
    .orderBy(desc(imports.month)).limit(1);
  let through = historical[0] ? LocalDate.endOfMonth(historical[0].month) : null;
  let firstOpen: LocalDate | null = null;
  for (const sheet of native) {
    if (sheet.state === 'closed') through = through === null ? sheet.to : LocalDate.max(through, sheet.to);
    else firstOpen = firstOpen === null ? sheet.from : LocalDate.min(firstOpen, sheet.from);
  }
  return through && firstOpen ? LocalDate.min(through, LocalDate.addDays(firstOpen, -1)) : through;
});

export const closedPeriodCoverage = defineQuery('worktime.closedPeriodCoverage', async (ctx, { scope, period }: { scope: StandardScope; period: Period }): Promise<SourceCoverage> => {
  const notes = [`${copy}.onlyClosed`, `${copy}.unknownSchedule`];
  if (await coverageScope(ctx, scope)) {
    const [historical] = await ctx.tx.select({ id: imports.id }).from(imports).where(and(eq(imports.organizationId, ctx.organization.id),
      scope.kind === 'legal_entity' ? eq(imports.legalEntityId, Id.parse(scope.id)) : undefined,
      gte(imports.month, LocalDate.startOfMonth(period.from)), lte(imports.month, period.to))).limit(1);
    if (historical) notes.push(`${copy}.includesImported`);
  }
  return { completeSince: null, notes };
});
