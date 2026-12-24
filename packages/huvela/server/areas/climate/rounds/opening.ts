/**
 * What opening a Round decides (4, 9, 10), shared by `previewAudience` (nothing written) and the
 * opening itself. Internal to the `rounds` group.
 *
 * In order: the members of the Audience on the opening date; one relationship each (never a
 * contractor's in an anonymous Round); who can be reached (a linked Host User) and who the fatigue
 * rule skips; the minimum N = max(5, the Organization's survey minimum); the refusals (fewer than
 * N reachable, or an audience or Reporting Group that differs from a recent anonymous Round by
 * between 1 and N − 1 people); the total-only rule under 2N reachable; the Reporting Groups; each
 * admitted person's group values; the Release Plan with its expected groups; the forecast.
 */
import { and, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import { linkedUsersOf } from '../../../kernel/access';
import { type AudienceDefinition, snapshotAudience } from '../../../kernel/audience';
import { revealsSmallChange } from '../../../kernel/disclosure';
import type { OperationContext } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { organizationMinimum } from '../../../kernel/questionnaire';
import { Duration } from '../../../kernel/quantities';
import { Instant, type LocalDate } from '../../../kernel/time';
import { revisionItems } from '../surveys/domain/content';
import { bankByKey } from '../surveys/bank';
import type { SurveyContent, SurveyKind } from '../surveys/domain/content';
import { type InScope, groupValuesOf, inScopeOf, membersOf, placementOf } from './audience';
import { type FormedGroup, type FormedGroups, formReportingGroups } from './domain/groups';
import {
  type Coverage, FATIGUE_DAYS, FREQUENT_SERIES_DAYS, type ForecastPoint, type GroupDimension, type InvitationKind, type RoundPlan, climateMinimum, coverageOf,
  dimensionMinimum, reportingGroupMinimum, roundPlan, skippedByFatigue, suppressionForecast,
} from './domain/rules';
import { type RoundIdentityMode, type UnreachableReason, climateReportingGroup, climateRound, climateRoundAudience } from './schema';

/** Who can sign in to answer, for a list of Persons: their linked Host Users. */
export type Reach = (ctx: OperationContext, personIds: readonly Id[]) => Promise<ReadonlyMap<Id, string>>;

export const linkedReach: Reach = (ctx, personIds) => linkedUsersOf(ctx, personIds);

/** Days back a recent anonymous Round is compared with. */
const GUARD_DAYS = 180;

export interface OpeningInput {
  readonly identityMode: RoundIdentityMode;
  readonly surveyKind: SurveyKind;
  /** The Series' cadence, when the Round is one of a Series. */
  readonly cadenceDays: number | null;
  readonly definition: AudienceDefinition;
  /** The stored version, at opening; `null` for a draft (the preview). */
  readonly audienceVersionId: Id | null;
  readonly dimensions: readonly GroupDimension[];
  readonly unitLevel: number;
  readonly content: SurveyContent;
  readonly on: LocalDate;
  /** The Round being opened, left out of the guard. */
  readonly roundId: Id | null;
}

export interface AudienceMember {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly userId: string | null;
  readonly reason: UnreachableReason | null;
  readonly group: Readonly<Record<string, string | null>>;
}

export interface PlannedGroup extends FormedGroup {
  readonly unitTop: Id;
  readonly id: Id;
  readonly minimum: number;
  readonly coverage: number | null;
}

export interface Opening {
  readonly minimum: number;
  readonly frequent: boolean;
  readonly totalOnly: boolean;
  readonly dimensions: readonly GroupDimension[];
  readonly coverage: Coverage;
  readonly notReachable: { readonly noUser: number; readonly fatigue: number };
  /** People with several qualifying relationships, whose values came from the one chosen. */
  readonly ambiguous: number;
  readonly members: readonly AudienceMember[];
  readonly groups: readonly PlannedGroup[];
  /** Each `unit_top` unit with its admitted count and whether it has a breakdown. */
  readonly unitTops: readonly { readonly id: Id; readonly admitted: number; readonly breakdown: boolean }[];
  readonly plan: RoundPlan & { readonly expectedGroups: readonly { readonly group: Readonly<Record<string, string | null>>; readonly admitted: number }[] };
  readonly forecast: readonly ForecastPoint[];
  /** Why the Round cannot open, or `null`. */
  readonly refusal: { readonly rule: 'audience_too_small' | 'differs_from_round'; readonly roundId?: Id } | null;
}

const fatigueKind = (kind: SurveyKind, inSeries: boolean): InvitationKind => (inSeries ? 'pulse' : kind);

/** How many climate invitations each Person received in the 30 days before now. */
export async function recentInvitations(ctx: OperationContext, personIds: readonly Id[], roundId: Id | null): Promise<Map<Id, number>> {
  const counts = new Map<Id, number>();
  if (personIds.length === 0) return counts;
  const now = ctx.clock.now();
  const since = Instant.minus(now, Duration.hours(24 * FATIGUE_DAYS));
  const invited = sql`coalesce(${climateRoundAudience.invitedAt}, ${climateRound.openedAt})`;
  const rows = await ctx.tx.select({ personId: climateRoundAudience.personId }).from(climateRoundAudience)
    .innerJoin(climateRound, and(eq(climateRound.organizationId, climateRoundAudience.organizationId), eq(climateRound.id, climateRoundAudience.roundId)))
    .where(and(
      eq(climateRoundAudience.organizationId, ctx.organization.id),
      inArray(climateRoundAudience.personId, [...personIds]),
      eq(climateRoundAudience.channel, 'user'),
      isNull(climateRound.suggestionMonth),
      gte(invited, since),
      lte(invited, now),
      ...(roundId ? [ne(climateRound.id, roundId)] : []),
    ));
  for (const row of rows) counts.set(row.personId, (counts.get(row.personId) ?? 0) + 1);
  return counts;
}

/** The anonymous Rounds opened in the last 180 days, with their Audience version and groups. */
async function recentRounds(ctx: OperationContext, roundId: Id | null) {
  const since = Instant.minus(ctx.clock.now(), Duration.hours(24 * GUARD_DAYS));
  const rounds = await ctx.tx.select({ id: climateRound.id, audienceVersionId: climateRound.audienceVersionId }).from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id),
    eq(climateRound.identityMode, 'anonymous'),
    isNull(climateRound.suggestionMonth),
    inArray(climateRound.state, ['open', 'closed', 'released']),
    gte(climateRound.openedAt, since),
    ...(roundId ? [ne(climateRound.id, roundId)] : []),
  ));
  if (rounds.length === 0) return [];
  const groups = await ctx.tx.select().from(climateReportingGroup)
    .where(and(eq(climateReportingGroup.organizationId, ctx.organization.id), inArray(climateReportingGroup.roundId, rounds.map(round => round.id))));
  return rounds.map(round => ({ ...round, groups: groups.filter(group => group.roundId === round.id) }));
}

/** Who of `scope` belongs to a group of units under a `unit_top` unit (`direct`: assigned to it). */
function membersOfGroup(scope: readonly InScope[], unitLevel: number, unitTop: Id, members: readonly string[]): Set<Id> {
  const set = new Set<Id>();
  for (const person of scope) {
    const placement = placementOf(person.facts, unitLevel);
    if (placement.unitTop === unitTop && members.includes(placement.child ?? 'direct')) set.add(person.personId);
  }
  return set;
}

/** Decides an opening on `input.on`, writing nothing. */
export async function decideOpening(ctx: OperationContext, input: OpeningInput, reach: Reach): Promise<Opening> {
  const anonymous = input.identityMode === 'anonymous';
  const snapshot = input.audienceVersionId ? await snapshotAudience(ctx, { version: input.audienceVersionId, on: input.on }) : null;
  const members = await membersOf(ctx, input.definition, input.on, snapshot ?? undefined);
  const ambiguous = [...members.values()].filter(rows => rows.length > 1).length;
  const scope = inScopeOf(members, anonymous);
  const users = await reach(ctx, scope.map(person => person.personId));
  const received = await recentInvitations(ctx, scope.map(person => person.personId), input.roundId);
  const kind = fatigueKind(input.surveyKind, input.cadenceDays !== null);
  const minimum = climateMinimum((await organizationMinimum(ctx, { family: 'survey' })).minGroupSize);
  const frequent = input.cadenceDays !== null && input.cadenceDays < FREQUENT_SERIES_DAYS;

  const reasons = new Map<Id, UnreachableReason | null>();
  for (const person of scope) {
    if (!users.has(person.personId)) reasons.set(person.personId, 'no_user');
    else if (skippedByFatigue(kind, received.get(person.personId) ?? 0)) reasons.set(person.personId, 'fatigue');
    else reasons.set(person.personId, null);
  }
  const admitted = scope.filter(person => reasons.get(person.personId) === null);
  const coverage = coverageOf(scope.length, admitted.length);
  const notReachable = {
    noUser: [...reasons.values()].filter(reason => reason === 'no_user').length,
    fatigue: [...reasons.values()].filter(reason => reason === 'fatigue').length,
  };

  const totalOnly = anonymous && admitted.length < 2 * minimum;
  const dimensions: readonly GroupDimension[] = !anonymous || totalOnly ? [] : input.dimensions;
  const threshold = reportingGroupMinimum(minimum, frequent);
  const placements = admitted.map(person => ({ personId: person.personId, ...placementOf(person.facts, input.unitLevel) }));
  const formed: FormedGroups = dimensions.includes('reporting_group') ? formReportingGroups(placements, threshold) : { groups: [], assignment: new Map<string, string | null>() };
  const groups: PlannedGroup[] = formed.groups.map(group => ({
    ...group,
    unitTop: Id.parse(group.unitTop),
    id: newId(),
    minimum: threshold,
    coverage: coverageOf(membersOfGroup(scope, input.unitLevel, Id.parse(group.unitTop), group.members).size, group.admitted).coverage,
  }));
  const idOf = new Map(groups.map(group => [group.key, group.id]));

  const unitTopCounts = new Map<Id, number>();
  for (const placement of placements) if (placement.unitTop) unitTopCounts.set(placement.unitTop, (unitTopCounts.get(placement.unitTop) ?? 0) + 1);
  const unitTops = [...unitTopCounts].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, count]) => ({ id, admitted: count, breakdown: groups.some(group => group.unitTop === id) }));

  const memberRows: AudienceMember[] = scope.map((person) => {
    const reason = reasons.get(person.personId) ?? null;
    const key = formed.assignment.get(person.personId) ?? null;
    return {
      personId: person.personId,
      relationshipId: person.facts.relationshipId,
      userId: reason === null ? users.get(person.personId) ?? null : null,
      reason,
      group: reason === null
        ? groupValuesOf({ facts: person.facts, dimensions, unitLevel: input.unitLevel, on: input.on, reportingGroup: key ? idOf.get(key) ?? null : null })
        : {},
    };
  });

  const bank = await bankByKey(ctx);
  const plan = roundPlan({ dimensions, minimum, frequent, items: revisionItems(input.content, bank) });
  const expected = new Map<string, { group: Record<string, string | null>; admitted: number }>();
  for (const member of memberRows) {
    if (member.reason !== null) continue;
    const signature = JSON.stringify(dimensions.map(code => member.group[code] ?? null));
    const entry = expected.get(signature) ?? { group: { ...member.group }, admitted: 0 };
    entry.admitted += 1;
    expected.set(signature, entry);
  }
  const expectedGroups = [...expected.values()];
  const forecast = forecastOf(plan, expectedGroups, minimum, frequent);

  let refusal: Opening['refusal'] = null;
  if (anonymous && admitted.length < minimum) refusal = { rule: 'audience_too_small' };
  if (anonymous && refusal === null) {
    const current = snapshot ?? [...members.keys()];
    for (const previous of await recentRounds(ctx, input.roundId)) {
      const before = await snapshotAudience(ctx, { version: previous.audienceVersionId, on: input.on });
      if (revealsSmallChange(before, current, minimum)) {
        refusal = { rule: 'differs_from_round', roundId: previous.id };
        break;
      }
      const differs = groups.some(group => previous.groups.some((old) => {
        if (old.unitTopId !== group.unitTop) return false;
        const then = membersOfGroup(admitted, input.unitLevel, old.unitTopId, old.members);
        const now = membersOfGroup(admitted, input.unitLevel, group.unitTop, group.members);
        return revealsSmallChange(then, now, minimum);
      }));
      if (differs) {
        refusal = { rule: 'differs_from_round', roundId: previous.id };
        break;
      }
    }
  }

  return {
    minimum,
    frequent,
    totalOnly,
    dimensions,
    coverage,
    notReachable,
    ambiguous,
    members: memberRows,
    groups,
    unitTops,
    plan: { ...plan, expectedGroups },
    forecast,
    refusal,
  };
}

/** The forecast over every planned cell but the total: each view's cells and the cells they contain. */
function forecastOf(
  plan: RoundPlan,
  expectedGroups: readonly { readonly group: Readonly<Record<string, string | null>>; readonly admitted: number }[],
  minimum: number,
  frequent: boolean,
): ForecastPoint[] {
  const cells = new Map<string, { admitted: number; minimum: number }>();
  for (const view of plan.views) {
    const subsets = view.groupBy.length === 2 ? [[view.groupBy[0]!], [...view.groupBy]] : [[...view.groupBy]];
    for (const fixed of subsets) {
      const cellMinimum = Math.max(minimum, ...fixed.map(code => dimensionMinimum(code as GroupDimension, minimum, frequent)));
      for (const expected of expectedGroups) {
        const key = JSON.stringify(fixed.map(code => [code, expected.group[code] ?? null]));
        const cell = cells.get(key) ?? { admitted: 0, minimum: cellMinimum };
        cell.admitted += expected.admitted;
        cells.set(key, cell);
      }
    }
  }
  const total = expectedGroups.reduce((sum, expected) => sum + expected.admitted, 0);
  return suppressionForecast([...cells.values()], { admitted: total, minimum });
}
