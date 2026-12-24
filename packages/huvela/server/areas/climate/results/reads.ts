/**
 * The reads of operation group `results`. Every one reads only the Round's stored Release, through
 * the viewer's lens (`lens.ts`): a cell the viewer may not read is not returned, and a cell under
 * its minimum is returned as hidden, never as zero.
 *
 * - `roundResults(ctx, { roundId, view? })`: one view of a Round's results (the total, a dimension,
 *   or the hierarchy of `unit_top` units and their Reporting Groups), each row with its Themes and
 *   eNPS, the delta against the previous released Round of the Series and the difference from the
 *   total; the total's items; the Drop Signals of readable cells; the sharing stages.
 * - `seriesTrend(ctx, { seriesId })`: a Series' released Rounds, a line per readable cell matched by
 *   composition, a point only in Rounds where the cell was shown; no headcount.
 * - `teamResults(ctx, {})`: the manager lens: the hierarchy cells of the units the viewer heads
 *   today, in the Rounds shared with managers.
 * - `releasedThemes(ctx, { roundId })`: the Theme scores of the cells the reader may read, what
 *   other areas cite (safety's psychosocial assessment), under the reader's own access.
 * - `mySharedResults(ctx, {})`: the viewer's Rounds (they were in the audience and still work
 *   here): the promised date, and once shared with everyone, the Organization total by Theme, eNPS,
 *   participation and coverage.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type PublishedCount, type ReleasedCell, TOTAL_VIEW } from '../../../kernel/questionnaire';
import type { Instant, LocalDate } from '../../../kernel/time';
import { type LocalizedText, climateToday, notFound, refuse, requirePermission } from '../surveys/kinds';
import { type Coverage, coverageOf, participationOf } from '../rounds/domain/rules';
import { type RoundRow, findRound } from '../rounds/rounds';
import { climateRound, climateRoundAudience, climateSeries } from '../rounds/schema';
import { comparableRelease, roundTitle } from './comparison';
import { type SharingStage, reached } from './domain/compare';
import { CLIMATE_RESULTS_EXPORT, CLIMATE_RESULTS_READ, CLIMATE_RESULTS_TEAM } from './kinds';
import { type Lens, headCells, lensOf } from './lens';
import { REPORTING_GROUP, type ReleaseViewEntry, type RoundRelease, hasRelease, isTotal, loadRelease, matchOf, previousRound } from './release';
import { type Sharing, sharingOf } from './sharing';
import { signalsOf } from './signals';
import {
  type DropSignalView, type GroupLabel, type ItemResultView, type MetricView, type ResultRowView, type ThemeRef,
  baselineOf, cellsOfView, enpsOf, itemsOf, labelsOf, namesOf, rowsOf, signalViews, themeRefs,
} from './views';

export interface ResultsViewEntry extends ReleaseViewEntry {
  /** Whether the viewer may read any cell of it. */
  readonly readable: boolean;
}

export interface RoundResultsView {
  readonly roundId: Id;
  readonly surveyId: Id;
  readonly title: LocalizedText;
  readonly seriesId: Id | null;
  readonly closedAt: Instant | null;
  readonly outcome: 'released' | 'insufficient';
  readonly insufficient: 'below_minimum' | 'expired' | null;
  readonly minimum: number | null;
  readonly sharing: Sharing;
  readonly views: readonly ResultsViewEntry[];
  /** The view shown. */
  readonly view: string;
  /** That view's own outcome: more than half of its groups hidden makes it `insufficient` as a whole. */
  readonly viewOutcome: 'released' | 'insufficient';
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  /** In scope and reachable, frozen at opening. */
  readonly coverage: Coverage | null;
  /** The total's answered count, where the viewer reads the total. */
  readonly answered: PublishedCount | null;
  readonly participation: number | null;
  /** Operational percentages for the Reporting Group rows this view can show. */
  readonly groupOperations: Readonly<Record<string, { readonly coverage: number | null; readonly participation: number | null }>>;
  readonly previous: { readonly roundId: Id; readonly closedAt: Instant | null } | null;
  readonly rows: readonly ResultRowView[];
  readonly items: readonly ItemResultView[];
  readonly signals: readonly DropSignalView[];
  /** The viewer may advance the sharing stage (`advanceSharing`). */
  readonly canAdvance: boolean;
  /** The viewer may export what they read (`exportResults`). */
  readonly canExport: boolean;
}

function notReadable(stage: SharingStage): HuvelaError {
  return new HuvelaError('no_access', {
    i18nKey: 'huvela.climate.errors.results_not_readable',
    params: { stage },
    message: 'climate: the viewer may read no cell of these results at this stage',
    details: { rule: 'results_not_readable', stage },
  });
}

/** A Round with its Release, refused when it has none. */
async function releasedRound(ctx: OperationContext, roundId: Id): Promise<RoundRelease> {
  const round = await findRound(ctx, roundId);
  if (!hasRelease(round)) throw refuse('domain_rule_violated', 'round_not_released');
  return loadRelease(ctx, round);
}

/** The viewer's lens on a Round and where its sharing stands. */
export async function readerOf(ctx: OperationContext, release: RoundRelease): Promise<{ sharing: Sharing; lens: Lens }> {
  const sharing = await sharingOf(ctx, release.round);
  return { sharing, lens: await lensOf(ctx, release, sharing.stage) };
}

/** The previous Round's Release, for deltas. */
async function previousRelease(ctx: OperationContext, round: RoundRow, team = false): Promise<RoundRelease | null> {
  const previous = await previousRound(ctx, round);
  if (!previous) return null;
  const release = await loadRelease(ctx, previous);
  const { stage } = await sharingOf(ctx, previous);
  const readable = team ? await headCells(ctx, release, stage) : (await lensOf(ctx, release, stage)).cells;
  return comparableRelease(release, readable);
}

export const roundResults = defineQuery('climate.roundResults', async (ctx, input: { roundId: Id; view?: string | null }): Promise<RoundResultsView> => {
  requirePermission(ctx, CLIMATE_RESULTS_READ);
  const release = await releasedRound(ctx, input.roundId);
  const { round } = release;
  const { sharing, lens } = await readerOf(ctx, release);
  if (release.outcome === 'released' && lens.cells.size === 0) throw notReadable(sharing.stage);
  if (release.outcome === 'insufficient' && !lens.whole) throw notReadable(sharing.stage);
  const names = await namesOf(ctx);
  const views: ResultsViewEntry[] = release.views.map(entry => ({
    ...entry,
    readable: release.cells.some(cell => lens.cells.has(cell.key) && (entry.key === TOTAL_VIEW ? isTotal(cell) : cell.views.includes(entry.key))),
  }));
  const asked = input.view ?? null;
  if (asked !== null && !views.some(entry => entry.key === asked)) throw notFound('climate_round');
  const preferred = views.find(entry => entry.readable && entry.groupBy.includes('reporting_group'))
    ?? views.find(entry => entry.readable && entry.key !== TOTAL_VIEW)
    ?? views[0]!;
  const view = asked ?? preferred.key;
  const total = release.cells.find(cell => isTotal(cell) && lens.cells.has(cell.key)) ?? null;
  const shown = cellsOfView(release, lens, view, names);
  const cells = view === TOTAL_VIEW || total === null ? shown : [total, ...shown];
  const baseline = baselineOf(await previousRelease(ctx, round));
  const exact = total?.answered && 'exact' in total.answered ? total.answered.exact : null;
  return {
    roundId: round.id,
    surveyId: round.surveyId,
    title: await roundTitle(ctx, round),
    seriesId: round.seriesId,
    closedAt: round.closedAt,
    outcome: release.outcome,
    insufficient: release.insufficient,
    minimum: round.minimum,
    sharing,
    views,
    view,
    viewOutcome: views.find(entry => entry.key === view)?.outcome ?? release.outcome,
    themes: await themeRefs(ctx, release.themes),
    enpsAsked: release.enpsAsked,
    coverage: round.inScope !== null && round.reachable !== null ? coverageOf(round.inScope, round.reachable) : null,
    answered: total?.answered ?? null,
    participation: exact !== null && round.reachable ? participationOf(exact, round.reachable) : null,
    groupOperations: Object.fromEntries(cells.flatMap((cell) => {
      const groupId = cell.group[REPORTING_GROUP] as Id | null | undefined;
      const group = groupId ? release.groups.get(groupId) : undefined;
      if (cell.decision !== 'shown' || !groupId || !group) return [];
      return [[cell.key, {
        coverage: round.releasePlan?.groupCoverage?.[groupId] ?? null,
        participation: cell.answered && 'exact' in cell.answered ? participationOf(cell.answered.exact, group.admitted) : null,
      }]] as const;
    })),
    previous: baseline ? { roundId: baseline.release.round.id, closedAt: baseline.release.round.closedAt } : null,
    rows: rowsOf({ release, cells, total, baseline, names, view }),
    items: await itemsOf(ctx, round, total),
    signals: signalViews((await signalsOf(ctx, round.id)).filter(signal => baseline?.cells.has(signal.match)), lens, release, names),
    canAdvance: lens.paths.includes('owner') && release.outcome === 'released' && sharing.stage !== 'everyone',
    canExport: ctx.can(CLIMATE_RESULTS_EXPORT) && (lens.cells.size > 0 || lens.whole),
  };
});

export interface TrendPoint {
  readonly roundId: Id;
  /** `null` where the cell was hidden, not readable or the Theme was not asked. */
  readonly themes: Readonly<Record<string, number | null>>;
  readonly enps: number | null;
}

export interface TrendLine {
  readonly key: string;
  readonly depth: 0 | 1 | 2;
  readonly labels: readonly GroupLabel[];
  readonly points: readonly TrendPoint[];
}

export interface SeriesTrendView {
  readonly seriesId: Id;
  readonly rounds: readonly { readonly roundId: Id; readonly closedAt: Instant | null; readonly outcome: 'released' | 'insufficient' }[];
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly lines: readonly TrendLine[];
}

function requireAnyResults(ctx: OperationContext): void {
  if (!ctx.can(CLIMATE_RESULTS_READ) && !ctx.can(CLIMATE_RESULTS_TEAM)) requirePermission(ctx, CLIMATE_RESULTS_READ);
}

/** The released Rounds of a Series, oldest first. */
async function seriesRounds(ctx: OperationContext, seriesId: Id): Promise<RoundRow[]> {
  const rows = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id),
    eq(climateRound.seriesId, seriesId),
    eq(climateRound.identityMode, 'anonymous'),
    inArray(climateRound.state, ['released', 'insufficient']),
  ));
  return rows.filter(hasRelease).sort((a, b) => ((a.closedAt ?? '') < (b.closedAt ?? '') ? -1 : 1));
}

export const seriesTrend = defineQuery('climate.seriesTrend', async (ctx, input: { seriesId: Id }): Promise<SeriesTrendView> => {
  requireAnyResults(ctx);
  const [series] = await ctx.tx.select({ id: climateSeries.id }).from(climateSeries)
    .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, input.seriesId)));
  if (!series) throw notFound('climate_series');
  const rounds = await seriesRounds(ctx, series.id);
  const names = await namesOf(ctx);
  const lines = new Map<string, { depth: 0 | 1 | 2; labels: readonly GroupLabel[]; points: Map<Id, TrendPoint> }>();
  const themeOrder: { theme: string; items: readonly string[] }[] = [];
  let enpsAsked = false;
  const read: { roundId: Id; closedAt: Instant | null; outcome: 'released' | 'insufficient' }[] = [];
  for (const round of rounds) {
    const release = await loadRelease(ctx, round);
    const { lens } = await readerOf(ctx, release);
    if (lens.cells.size === 0 && !lens.whole) continue;
    read.push({ roundId: round.id, closedAt: round.closedAt, outcome: release.outcome });
    for (const theme of release.themes) if (!themeOrder.some(entry => entry.theme === theme.theme)) themeOrder.push(theme);
    enpsAsked ||= release.enpsAsked;
    for (const cell of release.cells) {
      if (!lens.cells.has(cell.key)) continue;
      const match = matchOf(cell, release.groups);
      const line = lines.get(match) ?? { depth: isTotal(cell) ? 0 : cell.group.reporting_group !== undefined ? 2 : 1, labels: labelsOf(cell.group, release.groups, names), points: new Map() };
      line.labels = labelsOf(cell.group, release.groups, names);
      const shown = cell.decision === 'shown';
      line.points.set(round.id, {
        roundId: round.id,
        themes: Object.fromEntries(release.themes.map(theme => [theme.theme, shown ? cell.composites[theme.theme] ?? null : null])),
        enps: shown ? enpsOf(cell) : null,
      });
      lines.set(match, line);
    }
  }
  return {
    seriesId: series.id,
    rounds: read,
    themes: await themeRefs(ctx, themeOrder),
    enpsAsked,
    lines: [...lines.entries()]
      .sort(([a, x], [b, y]) => x.depth - y.depth || (a === TOTAL_VIEW ? -1 : b === TOTAL_VIEW ? 1 : a.localeCompare(b)))
      .map(([key, line]) => ({ key, depth: line.depth, labels: line.labels, points: read.map(entry => line.points.get(entry.roundId) ?? { roundId: entry.roundId, themes: {}, enps: null }) })),
  };
});

export interface TeamRoundView {
  readonly roundId: Id;
  readonly title: LocalizedText;
  readonly seriesId: Id | null;
  readonly closedAt: Instant | null;
  readonly stage: SharingStage;
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly previous: { readonly roundId: Id; readonly closedAt: Instant | null } | null;
  /** The groups the viewer heads, each against the total once the Round is shared with everyone. */
  readonly rows: readonly ResultRowView[];
  readonly signals: readonly DropSignalView[];
}

/** How many released Rounds the manager lens looks back over. */
const TEAM_ROUNDS = 12;

export const teamResults = defineQuery('climate.teamResults', async (ctx, _input: Record<string, never>): Promise<readonly TeamRoundView[]> => {
  requirePermission(ctx, CLIMATE_RESULTS_TEAM);
  const viewer = await accessContext(ctx);
  if (viewer.relationshipIds.length === 0) return [];
  const rounds = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id),
    eq(climateRound.identityMode, 'anonymous'),
    eq(climateRound.state, 'released'),
  )).orderBy(desc(climateRound.closedAt)).limit(TEAM_ROUNDS);
  const names = await namesOf(ctx);
  const out: TeamRoundView[] = [];
  for (const round of rounds) {
    const sharing = await sharingOf(ctx, round);
    if (!reached(sharing.stage, 'managers')) continue;
    const release = await loadRelease(ctx, round);
    const lens = await lensOf(ctx, release, sharing.stage);
    const headedKeys = await headCells(ctx, release, sharing.stage);
    const headed = release.cells.filter(cell => headedKeys.has(cell.key));
    if (headed.length === 0) continue;
    const [invitation] = sharing.stage === 'everyone' && viewer.personId !== null
      ? await ctx.tx.select({ personId: climateRoundAudience.personId }).from(climateRoundAudience).where(and(
          eq(climateRoundAudience.organizationId, ctx.organization.id),
          eq(climateRoundAudience.roundId, round.id),
          eq(climateRoundAudience.personId, viewer.personId),
        ))
      : [];
    const total = invitation || lens.whole ? release.cells.find(isTotal) ?? null : null;
    const view = release.views.find(entry => entry.groupBy.includes('reporting_group'))?.key ?? release.views.find(entry => entry.groupBy.includes('unit_top'))?.key ?? TOTAL_VIEW;
    const ordered = cellsOfView(release, { ...lens, cells: new Set(headed.map(cell => cell.key)) }, view, names);
    const extra = headed.filter(cell => !ordered.includes(cell));
    const cells: ReleasedCell[] = [...(total ? [total] : []), ...ordered, ...extra];
    const baseline = baselineOf(await previousRelease(ctx, round, true));
    out.push({
      roundId: round.id,
      title: await roundTitle(ctx, round),
      seriesId: round.seriesId,
      closedAt: round.closedAt,
      stage: sharing.stage,
      themes: await themeRefs(ctx, release.themes),
      enpsAsked: release.enpsAsked,
      previous: baseline ? { roundId: baseline.release.round.id, closedAt: baseline.release.round.closedAt } : null,
      rows: rowsOf({ release, cells, total, baseline, names, view }),
      signals: signalViews((await signalsOf(ctx, round.id)).filter(signal => baseline?.cells.has(signal.match)), { ...lens, cells: headedKeys }, release, names),
    });
  }
  return out;
});

export interface ReleasedThemesView {
  readonly roundId: Id;
  readonly closedAt: Instant | null;
  readonly themes: readonly ThemeRef[];
  readonly cells: readonly {
    readonly key: string;
    readonly labels: readonly GroupLabel[];
    /** A Theme's score where the cell shows it, else `null`. */
    readonly themes: Readonly<Record<string, number | null>>;
  }[];
}

export const releasedThemes = defineQuery('climate.releasedThemes', async (ctx, input: { roundId: Id }): Promise<ReleasedThemesView> => {
  requireAnyResults(ctx);
  const release = await releasedRound(ctx, input.roundId);
  const { lens } = await readerOf(ctx, release);
  const names = await namesOf(ctx);
  return {
    roundId: release.round.id,
    closedAt: release.round.closedAt,
    themes: await themeRefs(ctx, release.themes),
    cells: release.cells.filter(cell => lens.cells.has(cell.key)).map(cell => ({
      key: cell.key,
      labels: labelsOf(cell.group, release.groups, names),
      themes: Object.fromEntries(release.themes.map(theme => [theme.theme, cell.decision === 'shown' ? cell.composites[theme.theme] ?? null : null])),
    })),
  };
});

export type SharedReportingGroup
  = | { readonly state: 'hidden' }
    | { readonly state: 'shown'; readonly labels: readonly GroupLabel[]; readonly themes: Readonly<Record<string, number | null>> };

function sharedReportingGroup(release: RoundRelease, groupId: Id | null, names: Awaited<ReturnType<typeof namesOf>>): SharedReportingGroup | null {
  if (!release.round.shareReportingGroup) return null;
  const cell = groupId === null ? undefined : release.cells.find(entry => entry.group[REPORTING_GROUP] === groupId);
  if (cell?.decision !== 'shown' || !release.themes.some(theme => cell.composites[theme.theme] != null)) return { state: 'hidden' };
  return {
    state: 'shown',
    labels: labelsOf(cell.group, release.groups, names),
    themes: Object.fromEntries(release.themes.map(theme => [theme.theme, cell.composites[theme.theme] ?? null])),
  };
}

export interface SharedResultView {
  readonly roundId: Id;
  readonly title: LocalizedText;
  readonly closedAt: Instant | null;
  readonly shareOn: LocalDate;
  /** Shared with everyone. */
  readonly shared: boolean;
  /** The promised date passed and the results are not shared yet. */
  readonly late: boolean;
  /** Nothing could be released: too few answers. */
  readonly insufficient: boolean;
  readonly themes: readonly ThemeRef[];
  readonly enpsAsked: boolean;
  readonly reportingGroup: SharedReportingGroup | null;
  /** The Organization total, once shared. */
  readonly total: {
    readonly themes: Readonly<Record<string, MetricView>>;
    readonly enps: MetricView;
    readonly answered: PublishedCount | null;
    readonly participation: number | null;
    readonly coverage: Coverage | null;
  } | null;
}

export const mySharedResults = defineQuery('climate.mySharedResults', async (ctx, _input: Record<string, never>): Promise<readonly SharedResultView[]> => {
  requirePermission(ctx, 'huvela.self.use');
  const viewer = await accessContext(ctx);
  if (viewer.personId === null) return [];
  if ((await people(ctx).relationshipsOf(ctx, { personId: viewer.personId, on: climateToday(ctx) })).length === 0) return [];
  const rows = await ctx.tx.select({ round: climateRound, groupId: climateRoundAudience.sharedReportingGroupId }).from(climateRoundAudience)
    .innerJoin(climateRound, and(eq(climateRound.organizationId, climateRoundAudience.organizationId), eq(climateRound.id, climateRoundAudience.roundId)))
    .where(and(
      eq(climateRoundAudience.organizationId, ctx.organization.id),
      eq(climateRoundAudience.personId, viewer.personId),
      eq(climateRound.identityMode, 'anonymous'),
      inArray(climateRound.state, ['released', 'insufficient']),
    ))
    .orderBy(desc(climateRound.closedAt));
  const names = await namesOf(ctx);
  const out: SharedResultView[] = [];
  for (const { round, groupId } of rows) {
    if (!hasRelease(round)) continue;
    const sharing = await sharingOf(ctx, round);
    const shared = sharing.stage === 'everyone';
    const base = { roundId: round.id, title: await roundTitle(ctx, round), closedAt: round.closedAt, shareOn: round.shareOn, shared, late: sharing.late };
    if (!shared) {
      out.push({ ...base, insufficient: false, themes: [], enpsAsked: false, total: null, reportingGroup: null });
      continue;
    }
    const release = await loadRelease(ctx, round);
    const total = release.cells.find(isTotal) ?? null;
    const [row] = total ? rowsOf({ release, cells: [total], total, baseline: null, names, view: TOTAL_VIEW }) : [];
    const exact = total?.answered && 'exact' in total.answered ? total.answered.exact : null;
    out.push({
      ...base,
      insufficient: release.outcome === 'insufficient',
      themes: await themeRefs(ctx, release.themes),
      enpsAsked: release.enpsAsked,
      reportingGroup: sharedReportingGroup(release, groupId, names),
      total: row
        ? {
            themes: row.themes,
            enps: row.enps,
            answered: row.answered,
            participation: exact !== null && round.reachable ? participationOf(exact, round.reachable) : null,
            coverage: round.inScope !== null && round.reachable !== null ? coverageOf(round.inScope, round.reachable) : null,
          }
        : null,
    });
  }
  return out;
});
