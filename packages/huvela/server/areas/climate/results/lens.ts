/**
 * Who may read which cells of a Round's Release today, decided here and nowhere else. Internal to
 * the `results` group.
 *
 * - **Owners** (from the close): holders of `huvela.climate.manage` and `huvela.climate_results.read`
 *   through Grants whose scope contains the whole audience read every cell.
 * - **Leadership** (from that stage): any holder of `huvela.climate_results.read`. A Grant whose
 *   scope contains the whole audience reads every cell and the total; any other reads the
 *   hierarchy cells (`unit_top`, and the Reporting Groups nested in it) of the units inside its
 *   scope (`access.scopesOf`).
 * - **Managers** (from that stage): a holder of `huvela.climate_results.team` reads the hierarchy
 *   cells of the units they head today, or of a unit below one they head. A residual or a
 *   "(direct)" group belongs to its `unit_top` unit; a former head keeps nothing.
 * - **Everyone** (from that stage): the audience reads the total through `mySharedResults`, not here.
 *
 * "The whole audience" is the Round's frozen cohort, with the Legal Entity and unit each person had
 * when the Round opened: a scope contains it when it contains every one of them. The unit line
 * above a group is the one its members had then; headship is today's.
 */
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type GrantScope, accessContext, scopesOf } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RelationshipFacts, UNKNOWN, people, relationshipFacts } from '../../../kernel/people-port';
import type { ReleasedCell } from '../../../kernel/questionnaire';
import { LocalDate } from '../../../kernel/time';
import { CLIMATE_MANAGE, climateToday } from '../surveys/kinds';
import { placementOf } from '../rounds/audience';
import type { RoundRow } from '../rounds/rounds';
import { climateRoundAudience } from '../rounds/schema';
import { type SharingStage, reached } from './domain/compare';
import { CLIMATE_RESULTS_READ, CLIMATE_RESULTS_TEAM } from './kinds';
import { REPORTING_GROUP, type ReportingGroupRow, type RoundRelease, UNIT_TOP, openedOn } from './release';

/** How the viewer reads a Round's cells. */
export type LensPath = 'owner' | 'grant' | 'head';

export interface Lens {
  /** The total and every cell: the viewer's Grant contains the whole audience. */
  readonly whole: boolean;
  /** The keys of the cells the viewer may read. */
  readonly cells: ReadonlySet<string>;
  /** How they were reached, for the page and the audit trail. */
  readonly paths: readonly LensPath[];
}

/** The people in scope of a Round with their facts on its opening day. */
export async function cohortOf(ctx: OperationContext, round: RoundRow): Promise<readonly RelationshipFacts[]> {
  const rows = await ctx.tx.select({ relationshipId: climateRoundAudience.relationshipId }).from(climateRoundAudience)
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, round.id)));
  const ids = rows.flatMap(row => (row.relationshipId ? [row.relationshipId] : []));
  if (ids.length === 0) return [];
  return relationshipFacts(ctx, { on: openedOn(round), relationshipIds: ids });
}

const everywhere = (scope: GrantScope) => scope.legalEntityIds === null && scope.unitIds === null;

/** Whether one Grant's scope contains a set of people (their Legal Entity and own unit). */
function contains(scope: GrantScope, facts: readonly RelationshipFacts[], expected: number | null): boolean {
  if (everywhere(scope)) return true;
  if (facts.length === 0 || facts.length !== expected) return false;
  return facts.every(item => (scope.legalEntityIds === null || scope.legalEntityIds.includes(item.legalEntityId))
    && (scope.unitIds === null || (item.unitId !== UNKNOWN && scope.unitIds.includes(item.unitId))));
}

/** A hierarchy cell's unit: the `unit_top` unit, or the one unit a Reporting Group stands for; `null` for any other cell. */
export function anchorOf(cell: Pick<ReleasedCell, 'group'>, groups: ReadonlyMap<Id, ReportingGroupRow>): Id | null {
  const codes = Object.keys(cell.group);
  if (codes.includes(REPORTING_GROUP)) {
    const value = cell.group[REPORTING_GROUP] ?? null;
    const group = value === null ? undefined : groups.get(value as Id);
    if (!group) return null;
    const [only] = group.members;
    return !group.residual && group.members.length === 1 && only !== undefined && only !== 'direct' ? only as Id : group.unitTopId;
  }
  if (codes.length === 1 && codes[0] === UNIT_TOP) return (cell.group[UNIT_TOP] ?? null) as Id | null;
  return null;
}

/** The people of the cohort a hierarchy cell is about. */
function membersOf(cell: Pick<ReleasedCell, 'group'>, round: RoundRow, groups: ReadonlyMap<Id, ReportingGroupRow>, cohort: readonly RelationshipFacts[]): RelationshipFacts[] {
  const top = cell.group[UNIT_TOP] ?? null;
  const value = cell.group[REPORTING_GROUP];
  const group = value ? groups.get(value as Id) : undefined;
  return cohort.filter((item) => {
    const placement = placementOf(item, round.unitLevel);
    if (placement.unitTop === null || placement.unitTop !== top) return false;
    return group ? group.members.includes(placement.child ?? 'direct') : value === undefined;
  });
}

/** The unit and the units above it, as the cell's members had them at opening. */
function lineOf(anchor: Id, members: readonly RelationshipFacts[]): readonly Id[] {
  for (const item of members) {
    if (item.unitLine === UNKNOWN) continue;
    const index = item.unitLine.indexOf(anchor);
    if (index >= 0) return item.unitLine.slice(index);
  }
  return [anchor];
}

/** The unit line above a hierarchy cell's unit, as its members had it at opening. */
export function unitLineOf(cell: Pick<ReleasedCell, 'group'>, anchor: Id, round: RoundRow, groups: ReadonlyMap<Id, ReportingGroupRow>, cohort: readonly RelationshipFacts[]): readonly Id[] {
  return lineOf(anchor, membersOf(cell, round, groups, cohort));
}

async function scopesFor(ctx: OperationContext, capability: PermissionCode): Promise<readonly GrantScope[]> {
  return ctx.can(capability) ? (await scopesOf(ctx, { capability })).scopes : [];
}

/** Apply the same structural and stage rules to a request and to candidate notice recipients. */
export function grantLens(release: RoundRelease, stage: SharingStage, cohort: readonly RelationshipFacts[], read: readonly GrantScope[], manage: readonly GrantScope[]): Lens {
  const { round, groups } = release;
  const paths: LensPath[] = [];
  const wholeRead = read.some(scope => contains(scope, cohort, round.inScope));
  let whole = false;
  let partial: readonly GrantScope[] = [];
  if (wholeRead && manage.some(scope => contains(scope, cohort, round.inScope))) {
    whole = true;
    paths.push('owner');
  }
  if (reached(stage, 'leadership') && read.length > 0) {
    if (wholeRead) whole = true;
    partial = read;
    paths.push('grant');
  }
  const cells = new Set<string>();
  for (const cell of release.cells) {
    if (whole) {
      cells.add(cell.key);
      continue;
    }
    const anchor = anchorOf(cell, groups);
    if (anchor === null || partial.length === 0) continue;
    const members = membersOf(cell, round, groups, cohort);
    if (partial.some(scope => (scope.unitIds === null || scope.unitIds.includes(anchor))
      && (scope.legalEntityIds === null || (cohort.length === round.inScope && members.length > 0
        && members.every(item => scope.legalEntityIds!.includes(item.legalEntityId)))))) cells.add(cell.key);
  }
  return { whole, cells, paths };
}

/** The viewer's lens on a Release at the stage the Round stands at. */
export async function lensOf(ctx: OperationContext, release: RoundRelease, stage: SharingStage): Promise<Lens> {
  const cohort = await cohortOf(ctx, release.round);
  const lens = grantLens(release, stage, cohort, await scopesFor(ctx, CLIMATE_RESULTS_READ), await scopesFor(ctx, CLIMATE_MANAGE));
  const team = await headCells(ctx, release, stage, cohort);
  return team.size === 0 ? lens : { ...lens, cells: new Set([...lens.cells, ...team]), paths: [...lens.paths, 'head'] };
}

/** The manager surface never borrows reach from a Grant. */
export async function headCells(ctx: OperationContext, release: RoundRelease, stage: SharingStage, facts?: readonly RelationshipFacts[]): Promise<ReadonlySet<string>> {
  const { round, groups } = release;
  const cells = new Set<string>();
  const today = climateToday(ctx);
  if (!ctx.can(CLIMATE_RESULTS_TEAM) || !teamSharingOpen(ctx, round, stage)) return cells;
  const viewer = await accessContext(ctx);
  if (viewer.relationshipIds.length === 0) return cells;
  const cohort = facts ?? await cohortOf(ctx, round);
  const heads = new Map<Id, boolean>();
  const isHead = async (unitId: Id): Promise<boolean> => {
    const known = heads.get(unitId);
    if (known !== undefined) return known;
    const head = await people(ctx).unitHead(ctx, { unitId, on: today });
    const answer = head !== null && viewer.relationshipIds.includes(head);
    heads.set(unitId, answer);
    return answer;
  };
  for (const cell of release.cells) {
    const anchor = anchorOf(cell, groups);
    if (anchor === null) continue;
    for (const unit of unitLineOf(cell, anchor, round, groups, cohort)) {
      if (await isHead(unit)) {
        cells.add(cell.key);
        break;
      }
    }
  }
  return cells;
}

/** Headship alone gives no early access, even if the owner has already advanced the stage. */
export function teamSharingOpen(ctx: OperationContext, round: RoundRow, stage: SharingStage): boolean {
  return reached(stage, 'managers') && LocalDate.compare(climateToday(ctx), round.shareOn) > 0;
}
