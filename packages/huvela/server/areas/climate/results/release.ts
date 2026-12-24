/**
 * A Round's one Release as the `results` group reads it (ADR 0130): every view of the frozen plan
 * with its outcome, every released cell once, the Themes the Round asked with their items, and the
 * Reporting Groups the Round decided at opening. Nothing is read but the stored Release
 * (`readRelease`): no cell, count or value outside it exists here. Internal to the group.
 */
import { and, desc, eq, lt } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type ReleasedCell, TOTAL_VIEW, readRelease } from '../../../kernel/questionnaire';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { ENPS_KEY } from '../surveys/bank-shipped';
import { itemIdOf } from '../surveys/domain/content';
import { type RoundRow, findRound } from '../rounds/rounds';
import { climateReportingGroup, climateRound } from '../rounds/schema';
import type { CellFigures, ThemeItems } from './domain/compare';

/** The engine item id of the eNPS item. */
export const ENPS_ITEM = itemIdOf({ kind: 'bank', key: ENPS_KEY });

/** The hierarchy dimensions: their cells are read by Unit Heads and by Grants over the unit. */
export const UNIT_TOP = 'unit_top';
export const REPORTING_GROUP = 'reporting_group';

export type ReportingGroupRow = typeof climateReportingGroup.$inferSelect;

export interface ReleaseViewEntry {
  readonly key: string;
  /** The dimensions it breaks down by; none for the total. */
  readonly groupBy: readonly string[];
  readonly outcome: 'released' | 'insufficient';
}

export interface RoundRelease {
  readonly round: RoundRow;
  readonly outcome: 'released' | 'insufficient';
  readonly insufficient: 'below_minimum' | 'expired' | null;
  /** The total first, then the plan's views in order. */
  readonly views: readonly ReleaseViewEntry[];
  /** Every released cell once, total first. */
  readonly cells: readonly ReleasedCell[];
  /** The Themes the Round asked, each with its items, in the plan's order. */
  readonly themes: readonly ThemeItems[];
  readonly enpsAsked: boolean;
  readonly groups: ReadonlyMap<Id, ReportingGroupRow>;
  readonly releasedAt: Instant;
}

interface StoredPlan {
  readonly views?: readonly { readonly key: string; readonly groupBy: readonly string[] }[];
  readonly composites?: readonly { readonly key: string; readonly items: readonly string[] }[];
}

const planOf = (round: RoundRow): StoredPlan => (round.releasePlan ?? {}) as StoredPlan;

/** Whether a Round has a Release to read: anonymous and closed with one. */
export const hasRelease = (round: RoundRow) => round.suggestionMonth === null && round.identityMode === 'anonymous' && round.collectionId !== null && (round.state === 'released' || round.state === 'insufficient');

/** The day a Round opened, which its cohort's facts are read on. */
export const openedOn = (round: RoundRow): LocalDate => Instant.inZone(round.openedAt ?? round.opensAt, TimeZone.utc).date;

/** The Round's Reporting Groups by id. */
export async function reportingGroups(ctx: OperationContext, roundId: Id): Promise<Map<Id, ReportingGroupRow>> {
  const rows = await ctx.tx.select().from(climateReportingGroup)
    .where(and(eq(climateReportingGroup.organizationId, ctx.organization.id), eq(climateReportingGroup.roundId, roundId)));
  return new Map(rows.map(row => [row.id, row]));
}

/** The Release of a Round that has one. */
export async function loadRelease(ctx: OperationContext, round: RoundRow): Promise<RoundRelease> {
  if (!hasRelease(round)) throw new TypeError('Only a released anonymous Round has a Release');
  const plan = planOf(round);
  const collectionId = round.collectionId!;
  const total = await readRelease(ctx, { collectionId, view: TOTAL_VIEW });
  const views: ReleaseViewEntry[] = [{ key: TOTAL_VIEW, groupBy: [], outcome: total.viewOutcome }];
  const cells = new Map<string, ReleasedCell>(total.cells.map(cell => [cell.key, cell]));
  for (const view of plan.views ?? []) {
    const read = await readRelease(ctx, { collectionId, view: view.key });
    views.push({ key: view.key, groupBy: view.groupBy, outcome: read.viewOutcome });
    for (const cell of read.cells) if (!cells.has(cell.key)) cells.set(cell.key, cell);
  }
  const themes = (plan.composites ?? []).map(composite => ({ theme: composite.key, items: composite.items }));
  const all = [...cells.values()];
  return {
    round,
    outcome: total.outcome,
    insufficient: total.insufficient,
    views,
    cells: all,
    themes,
    enpsAsked: all.some(cell => cell.items[ENPS_ITEM] !== undefined),
    groups: await reportingGroups(ctx, round.id),
    releasedAt: total.releasedAt,
  };
}

/** The Release of a Round by id, or `null` when it has none. */
export async function releaseOf(ctx: OperationContext, roundId: Id): Promise<RoundRelease | null> {
  const round = await findRound(ctx, roundId);
  return hasRelease(round) ? loadRelease(ctx, round) : null;
}

/** The chosen standalone baseline, or the previous released Round of the same Series. */
export async function previousRound(ctx: OperationContext, round: RoundRow): Promise<RoundRow | null> {
  if (round.closedAt === null) return null;
  const selected = round.seriesId !== null
    ? eq(climateRound.seriesId, round.seriesId)
    : round.comparisonRoundId !== null ? eq(climateRound.id, round.comparisonRoundId) : null;
  if (!selected) return null;
  const [row] = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id),
    selected,
    eq(climateRound.identityMode, 'anonymous'),
    eq(climateRound.state, 'released'),
    lt(climateRound.closedAt, round.closedAt),
  )).orderBy(desc(climateRound.closedAt)).limit(1);
  return row ?? null;
}

/** Whether a cell is the total of the Round. */
export const isTotal = (cell: ReleasedCell) => Object.keys(cell.group).length === 0;

/**
 * The comparison key of a cell: the same group with the same composition in two Rounds. A
 * Reporting Group compares by its `unit_top` unit and the units it merges, never by its id (a new
 * id each Round); every other value by itself.
 */
export function matchOf(cell: ReleasedCell, groups: ReadonlyMap<Id, ReportingGroupRow>): string {
  const parts = Object.keys(cell.group).sort().map((code) => {
    const value = cell.group[code] ?? null;
    if (code === REPORTING_GROUP && value !== null) {
      const group = groups.get(value as Id);
      return group ? `${code}=${group.unitTopId}/${[...group.members].sort().join('+')}/${group.residual ? 'residual' : 'unit'}` : `${code}=?`;
    }
    return `${code}=${value ?? ''}`;
  });
  return parts.length === 0 ? TOTAL_VIEW : parts.join('|');
}

/** What the comparison reads of a cell: its released favourable shares and eNPS, nothing else. */
export function figuresOf(cell: ReleasedCell, groups: ReadonlyMap<Id, ReportingGroupRow>): CellFigures {
  const favourable: Record<string, number> = {};
  let enps: number | null = null;
  for (const [item, result] of Object.entries(cell.items)) {
    if (result.decision !== 'shown') continue;
    if (item === ENPS_ITEM) {
      enps = result.enps;
      continue;
    }
    const share = result.bands.find(band => band.value === 'favourable');
    if (share) favourable[item] = share.percent;
  }
  return { match: matchOf(cell, groups), answered: cell.decision === 'shown' ? cell.answered : null, favourable, enps };
}
