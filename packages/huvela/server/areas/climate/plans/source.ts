import { and, asc, eq, gt, lte } from 'drizzle-orm';
import { accessContext, scopesOf } from '../../../kernel/access';
import type { PlanScope } from '../../../kernel/action-plans';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people, relationshipFacts } from '../../../kernel/people-port';
import type { ReleasedCell } from '../../../kernel/questionnaire';
import { placementOf } from '../rounds/audience';
import { climateRound, climateRoundAudience } from '../rounds/schema';
import { commonItems, deltaOf, themeScore } from '../results/domain/compare';
import { anchorOf, cohortOf, headCells, lensOf } from '../results/lens';
import { ENPS_ITEM, REPORTING_GROUP, UNIT_TOP, type RoundRelease, figuresOf, hasRelease, isTotal, loadRelease, matchOf } from '../results/release';
import { sharingOf } from '../results/sharing';
import { labelsOf, namesOf, themeRefs } from '../results/views';
import { bankByKey } from '../surveys/bank';
import { itemIdOf } from '../surveys/domain/content';
import { CLIMATE_PLANS_MANAGE, climateToday } from '../surveys/kinds';

export const PLAN_TEAM = 'huvela.climate_plans.team';
export const bankKey = (key: string) => /^bank\.[a-z0-9_]+\.\d+$/.test(key);

export interface FindingSource {
  readonly roundId: Id;
  readonly cellKey: string;
  readonly kind: 'theme' | 'item';
  readonly key: string;
}

export interface ReleasedFinding {
  readonly release: RoundRelease;
  readonly cell: ReleasedCell;
  readonly scope: PlanScope;
}

function measure(release: RoundRelease, cell: ReleasedCell, source: FindingSource, items?: readonly string[]): number | null {
  if (cell.decision !== 'shown') return null;
  const figures = figuresOf(cell, release.groups);
  if (source.kind === 'theme') {
    const composite = cell.composites[source.key];
    if (composite == null) return null;
    return items ? themeScore(figures, items) : composite;
  }
  if (!bankKey(source.key)) return null;
  const item = itemIdOf({ kind: 'bank', key: source.key });
  return figures.favourable[item] ?? (item === ENPS_ITEM ? figures.enps : null);
}

function showsSource(release: RoundRelease, cell: ReleasedCell, source: FindingSource): boolean {
  if (cell.decision !== 'shown') return false;
  if (source.kind === 'theme') return release.themes.some(theme => theme.theme === source.key) && cell.composites[source.key] != null;
  return bankKey(source.key) && cell.items[itemIdOf({ kind: 'bank', key: source.key })]?.decision === 'shown';
}

export async function releasedFinding(ctx: OperationContext, source: FindingSource): Promise<ReleasedFinding | null> {
  const [round] = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.id, source.roundId),
    eq(climateRound.state, 'released'), lte(climateRound.closedAt, ctx.clock.now()),
  ));
  if (!round || !hasRelease(round)) return null;
  const release = await loadRelease(ctx, round);
  const cell = release.cells.find(candidate => candidate.key === source.cellKey);
  if (!cell || !showsSource(release, cell, source)) return null;
  return scopedCell(ctx, release, cell);
}

async function scopedCell(ctx: OperationContext, release: RoundRelease, cell: ReleasedCell): Promise<ReleasedFinding | null> {
  if (isTotal(cell)) return { release, cell, scope: { kind: 'organization' } };
  if (Object.keys(cell.group).length !== 2 || !cell.group[REPORTING_GROUP] || !cell.group[UNIT_TOP]) return null;
  const unitId = anchorOf(cell, release.groups);
  const group = release.groups.get(cell.group[REPORTING_GROUP] as Id);
  if (!unitId || !group) return null;
  const cohort = await cohortOf(ctx, release.round);
  const entities = new Set(cohort.filter((row) => {
    const place = placementOf(row, release.round.unitLevel);
    return place.unitTop === group.unitTopId && group.members.includes(place.child ?? 'direct');
  }).map(row => row.legalEntityId));
  const legalEntityId = cohort.length === release.round.inScope && entities.size === 1 ? [...entities][0] ?? null : null;
  return { release, cell, scope: { kind: 'unit', unitId, legalEntityId } };
}

export const planSources = defineQuery('climate.planSources', async (ctx, input: { roundId: Id }) => {
  if (!ctx.can(CLIMATE_PLANS_MANAGE) && !ctx.can(PLAN_TEAM)) return [];
  const [round] = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.id, input.roundId),
    eq(climateRound.state, 'released'), lte(climateRound.closedAt, ctx.clock.now()),
  ));
  if (!round || !hasRelease(round)) return [];
  const release = await loadRelease(ctx, round);
  const names = await namesOf(ctx);
  const bank = await bankByKey(ctx);
  const themes = await themeRefs(ctx, release.themes);
  const choices = [];
  for (const cell of release.cells) {
    const candidate = await scopedCell(ctx, release, cell);
    if (!candidate || cell.decision !== 'shown' || !(await staffAccess(ctx, candidate))) continue;
    const metrics = [
      ...themes.map(row => ({ kind: 'theme' as const, key: row.code, label: row.name ?? {} })),
      ...[...bank.values()].map(row => ({ kind: 'item' as const, key: row.key, label: row.text })),
    ].filter(row => showsSource(release, cell, { ...row, roundId: round.id, cellKey: cell.key }));
    if (metrics.length > 0) choices.push({ cellKey: cell.key, group: candidate.scope.kind === 'unit', labels: labelsOf(cell.group, release.groups, names), metrics });
  }
  return choices;
});

/** The specialist Grant must reach the plan's scope and the source cell must be independently readable. */
export async function staffAccess(ctx: OperationContext, finding: ReleasedFinding): Promise<'grant' | 'head' | null> {
  const { release, cell, scope } = finding;
  const { stage } = await sharingOf(ctx, release.round);
  if (ctx.can(CLIMATE_PLANS_MANAGE)) {
    const grants = await scopesOf(ctx, { capability: CLIMATE_PLANS_MANAGE });
    if (grants.scopes.some(grant => (grant.legalEntityIds === null || (scope.kind === 'unit' && scope.legalEntityId && grant.legalEntityIds.includes(scope.legalEntityId)))
      && (grant.unitIds === null || (scope.kind === 'unit' && grant.unitIds.includes(scope.unitId))))) {
      if ((await lensOf(ctx, release, stage)).cells.has(cell.key)) return 'grant';
    }
  }
  if (ctx.can(PLAN_TEAM) && (await headCells(ctx, release, stage)).has(cell.key)) return 'head';
  return null;
}

/** Organization publication is for the Round audience; group publication follows today's placement. */
export async function respondentAccess(ctx: OperationContext, finding: ReleasedFinding, visibility: string): Promise<boolean> {
  if (visibility === 'owners' || !ctx.can('huvela.self.use')) return false;
  const { release, cell } = finding;
  if ((await sharingOf(ctx, release.round)).stage !== 'everyone') return false;
  const viewer = await accessContext(ctx);
  if (!viewer.personId) return false;
  const on = climateToday(ctx);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId: viewer.personId, on });
  if (relationships.length === 0) return false;
  if (visibility === 'organization') {
    const [audience] = await ctx.tx.select({ personId: climateRoundAudience.personId }).from(climateRoundAudience).where(and(
      eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, release.round.id),
      eq(climateRoundAudience.personId, viewer.personId),
    )).limit(1);
    return audience !== undefined;
  }
  const group = release.groups.get(cell.group[REPORTING_GROUP] as Id);
  if (!group) return false;
  const facts = await relationshipFacts(ctx, { on, relationshipIds: relationships.map(row => row.relationshipId) });
  return facts.some((row) => {
    const place = placementOf(row, release.round.unitLevel);
    return place.unitTop === group.unitTopId && group.members.includes(place.child ?? 'direct');
  });
}

export async function ownerLeft(ctx: OperationContext, ownerPersonId: Id, finding: ReleasedFinding): Promise<boolean> {
  if (finding.scope.kind !== 'unit') return false;
  const on = climateToday(ctx);
  const head = await people(ctx).unitHead(ctx, { unitId: finding.scope.unitId, on });
  if (head === null) return true;
  const roles = await people(ctx).relationshipsOf(ctx, { personId: ownerPersonId, on });
  return !roles.some(row => row.relationshipId === head);
}

export async function nextComparison(ctx: OperationContext, source: FindingSource, finding: ReleasedFinding) {
  const { release, cell } = finding;
  const { round } = release;
  if (!round.seriesId || !round.closedAt) return null;
  const [next] = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.seriesId, round.seriesId),
    eq(climateRound.state, 'released'), eq(climateRound.identityMode, 'anonymous'),
    gt(climateRound.closedAt, round.closedAt), lte(climateRound.closedAt, ctx.clock.now()),
  )).orderBy(asc(climateRound.closedAt), asc(climateRound.id)).limit(1);
  if (!next || !hasRelease(next)) return null;
  const current = await loadRelease(ctx, next);
  const match = matchOf(cell, release.groups);
  const afterCell = current.cells.find(candidate => matchOf(candidate, current.groups) === match);
  if (!afterCell || !(await lensOf(ctx, current, (await sharingOf(ctx, next)).stage)).cells.has(afterCell.key)) return null;
  const items = source.kind === 'theme'
    ? commonItems(
        current.themes.find(theme => theme.theme === source.key)?.items ?? [],
        release.themes.find(theme => theme.theme === source.key)?.items ?? [],
      )
    : undefined;
  const before = measure(release, cell, source, items);
  const after = measure(current, afterCell, source, items);
  const delta = deltaOf({ value: after, answered: afterCell.answered }, { value: before, answered: cell.answered });
  return delta && before !== null && after !== null ? { roundId: next.id, before, after, delta } : null;
}
