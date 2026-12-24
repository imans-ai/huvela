import { and, desc, eq, lte } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { climateRound } from '../rounds/schema';
import type { RoundRow } from '../rounds/rounds';
import { CLIMATE_MANAGE, type LocalizedText, requirePermission } from '../surveys/kinds';
import { climateSurveyRevision } from '../surveys/schema';
import { canCompare } from './domain/compare';
import { CLIMATE_RESULTS_READ } from './kinds';
import { lensOf } from './lens';
import { type RoundRelease, hasRelease, loadRelease } from './release';
import { sharingOf } from './sharing';

const candidates = (ctx: OperationContext) => and(
  eq(climateRound.organizationId, ctx.organization.id),
  eq(climateRound.identityMode, 'anonymous'),
  eq(climateRound.state, 'released'),
  lte(climateRound.closedAt, ctx.clock.now()),
);

async function hasReadableCell(ctx: OperationContext, round: RoundRow): Promise<boolean> {
  if (!hasRelease(round)) return false;
  const release = await loadRelease(ctx, round);
  const lens = await lensOf(ctx, release, (await sharingOf(ctx, round)).stage);
  return release.outcome === 'released' && release.cells.some(cell => cell.decision === 'shown' && canCompare(cell.answered) && lens.cells.has(cell.key));
}

export async function canSelectComparison(ctx: OperationContext, roundId: Id): Promise<boolean> {
  if (!ctx.can(CLIMATE_RESULTS_READ)) return false;
  const [round] = await ctx.tx.select().from(climateRound).where(and(candidates(ctx), eq(climateRound.id, roundId)));
  return round !== undefined && await hasReadableCell(ctx, round);
}

export async function roundTitle(ctx: OperationContext, round: RoundRow): Promise<LocalizedText> {
  const [revision] = await ctx.tx.select({ content: climateSurveyRevision.content }).from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id),
    eq(climateSurveyRevision.surveyId, round.surveyId),
    eq(climateSurveyRevision.number, round.surveyRevision),
  ));
  return revision?.content.title ?? {};
}

export interface ComparisonRoundView {
  readonly roundId: Id;
  readonly title: LocalizedText;
  readonly closedAt: Instant;
}

/** Only baselines the scheduler may read now; each individual comparison rechecks both lenses. */
export const comparisonRounds = defineQuery('climate.comparisonRounds', async (ctx, _input: Record<string, never>): Promise<ComparisonRoundView[]> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  if (!ctx.can(CLIMATE_RESULTS_READ)) return [];
  const rows = await ctx.tx.select().from(climateRound).where(candidates(ctx)).orderBy(desc(climateRound.closedAt), climateRound.id);
  const result: ComparisonRoundView[] = [];
  for (const round of rows) {
    if (round.closedAt && await hasReadableCell(ctx, round)) result.push({ roundId: round.id, title: await roundTitle(ctx, round), closedAt: round.closedAt });
  }
  return result;
});

export function comparableRelease(release: RoundRelease, readable: ReadonlySet<string>): RoundRelease | null {
  const cells = release.cells.filter(cell => readable.has(cell.key));
  if (!cells.some(cell => cell.decision === 'shown' && canCompare(cell.answered))) return null;
  return { ...release, cells };
}
