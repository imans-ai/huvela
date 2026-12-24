/**
 * Reads of operation group `rounds`:
 *
 * - `previewAudience(ctx, { roundDraft })`: what opening the draft now would decide, writing
 *   nothing: Survey Coverage (in scope, reachable, and why not), the Reporting Groups with their
 *   admitted counts, the suppression forecast from 10% to 100% participation, and why it could not
 *   open. Counts only: it names nobody.
 * - `roundProgress(ctx, { roundId })`: a Round's settings and progress: coverage while open, and
 *   after close the answered count and participation as the Release publishes them (exact only
 *   where the Release says so). Nobody, at any Permission, sees who has or has not answered.
 * - `surveyRounds(ctx, { surveyId })`: the Rounds of a Survey.
 * - `myInvitations(ctx, {})`: the viewer's open invitations, answered on the questionnaire
 *   kernel's page, with the notes the viewer's countries add to a survey's introduction.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { parseAudienceDefinition } from '../../../kernel/audience';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type PublishedCount, myAdmissions, readRelease } from '../../../kernel/questionnaire';
import { type Instant, LocalDate } from '../../../kernel/time';
import { unitTree } from '../../org';
import { invitationPlanLine } from '../plans/registration';
import type { SurveyKind } from '../surveys/domain/content';
import { CLIMATE_VIEW, type LocalizedText, climateToday, refuse, requirePermission } from '../surveys/kinds';
import { introNotes } from '../surveys/notes';
import { climateSurvey, climateSurveyRevision } from '../surveys/schema';
import { findSurvey, latestRevision } from '../surveys/surveys';
import { type Coverage, type ForecastPoint, type GroupDimension, coverageOf, participationOf } from './domain/rules';
import { type Reach, decideOpening, linkedReach } from './opening';
import { cadenceOf, checkSettings, findRound } from './rounds';
import { type RoundIdentityMode, type RoundState, type UnreachableReason, climateReportingGroup, climateRound, climateRoundAudience } from './schema';

export interface GroupMemberView {
  /** A unit id, or `direct` for the people assigned to the `unit_top` unit itself. */
  readonly id: string;
  readonly name: string | null;
}

export interface ReportingGroupView {
  readonly id: Id;
  readonly unitTopId: Id;
  readonly unitTopName: string | null;
  readonly members: readonly GroupMemberView[];
  readonly residual: boolean;
  readonly admitted: number;
}

export interface AudiencePreviewView {
  readonly on: LocalDate;
  readonly minimum: number;
  readonly totalOnly: boolean;
  readonly dimensions: readonly GroupDimension[];
  readonly coverage: Coverage;
  readonly notReachable: { readonly noUser: number; readonly fatigue: number };
  readonly ambiguous: number;
  readonly reportingGroupMinimum: number | null;
  readonly groups: readonly ReportingGroupView[];
  readonly unitTops: readonly { readonly id: Id; readonly name: string | null; readonly admitted: number; readonly breakdown: boolean }[];
  readonly forecast: readonly ForecastPoint[];
  readonly refusal: { readonly rule: string; readonly roundId: Id | null } | null;
}

export interface RoundDraftInput {
  readonly surveyId: Id;
  readonly roundId?: Id | null;
  readonly identityMode: RoundIdentityMode;
  readonly audience?: unknown;
  readonly dimensions: readonly string[];
  readonly unitLevel?: number | null;
  readonly seriesId?: Id | null;
}

/** Unit names on a date, for labels; empty where the structure has none (a test's fake units). */
async function unitNames(ctx: OperationContext, on: LocalDate): Promise<ReadonlyMap<Id, string>> {
  try {
    const tree = await unitTree(ctx, { on });
    return new Map(tree.units.map(unit => [unit.id, unit.name]));
  }
  catch {
    return new Map();
  }
}

function groupViews(groups: readonly { id: Id; unitTop: Id; members: readonly string[]; residual: boolean; admitted: number }[], names: ReadonlyMap<Id, string>): ReportingGroupView[] {
  return groups.map(group => ({
    id: group.id,
    unitTopId: group.unitTop,
    unitTopName: names.get(group.unitTop) ?? null,
    members: group.members.map(member => ({ id: member, name: member === 'direct' ? null : names.get(Id.parse(member)) ?? null })),
    residual: group.residual,
    admitted: group.admitted,
  }));
}

/** The preview of a draft, with whom `reach` can reach (the demo story passes its cast). */
export async function previewWith(ctx: OperationContext, input: RoundDraftInput, reach: Reach): Promise<AudiencePreviewView> {
  const unitLevel = input.unitLevel ?? 1;
  const dimensions = checkSettings({ identityMode: input.identityMode, dimensions: input.dimensions, unitLevel });
  const survey = await findSurvey(ctx, input.surveyId);
  if (input.identityMode === 'identified' && survey.kind !== 'custom') throw refuse('domain_rule_violated', 'identified_custom_only', ['identityMode']);
  const revision = await latestRevision(ctx, survey.id);
  const on = climateToday(ctx);
  const opening = await decideOpening(ctx, {
    identityMode: input.identityMode,
    surveyKind: survey.kind,
    cadenceDays: await cadenceOf(ctx, input.seriesId ?? null),
    definition: parseAudienceDefinition(input.audience),
    audienceVersionId: null,
    dimensions,
    unitLevel,
    content: revision?.content ?? survey.content,
    on,
    roundId: input.roundId ?? null,
  }, reach);
  const names = await unitNames(ctx, on);
  return {
    on,
    minimum: opening.minimum,
    totalOnly: opening.totalOnly,
    dimensions: opening.dimensions,
    coverage: opening.coverage,
    notReachable: opening.notReachable,
    ambiguous: opening.ambiguous,
    reportingGroupMinimum: opening.groups[0]?.minimum ?? null,
    groups: groupViews(opening.groups, names),
    unitTops: opening.unitTops.map(top => ({ ...top, name: names.get(top.id) ?? null })),
    forecast: opening.forecast,
    refusal: opening.refusal ? { rule: opening.refusal.rule, roundId: opening.refusal.roundId ?? null } : null,
  };
}

export const previewAudience = defineQuery('climate.previewAudience', async (ctx, input: { roundDraft: RoundDraftInput }): Promise<AudiencePreviewView> => {
  requirePermission(ctx, CLIMATE_VIEW);
  return previewWith(ctx, input.roundDraft, linkedReach);
});

export interface RoundView {
  readonly id: Id;
  readonly suggestionWindow: boolean;
  readonly surveyId: Id;
  readonly surveyKind: SurveyKind;
  readonly title: LocalizedText;
  readonly surveyRevision: number;
  readonly minutes: number;
  readonly seriesId: Id | null;
  readonly comparisonRoundId: Id | null;
  readonly shareReportingGroup: boolean;
  readonly identityMode: RoundIdentityMode;
  readonly audienceVersionId: Id;
  readonly dimensions: readonly string[];
  readonly unitLevel: number;
  readonly opensAt: Instant;
  readonly closesAt: Instant;
  readonly shareOn: LocalDate;
  readonly state: RoundState;
  /** The Collection's minimum group size, once open. */
  readonly minimum: number | null;
  readonly totalOnly: boolean;
  /** In scope and reachable, frozen at opening; `null` before. */
  readonly coverage: Coverage | null;
  readonly notReachable: { readonly noUser: number; readonly fatigue: number } | null;
  readonly groups: readonly ReportingGroupView[];
  /** After close, as the Release publishes it: exact, or a range; `null` before close or when nothing was released. */
  readonly answered: PublishedCount | null;
  /** answered ÷ reachable, only where the answered count is exact. */
  readonly participation: number | null;
  readonly version: number;
}

async function revisionOf(ctx: OperationContext, surveyId: Id, number: number) {
  const [row] = await ctx.tx.select().from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id),
    eq(climateSurveyRevision.surveyId, surveyId),
    eq(climateSurveyRevision.number, number),
  ));
  return row ?? null;
}

export const roundProgress = defineQuery('climate.roundProgress', async (ctx, input: { roundId: Id }): Promise<RoundView> => {
  requirePermission(ctx, CLIMATE_VIEW);
  const row = await findRound(ctx, input.roundId);
  const survey = await findSurvey(ctx, row.surveyId);
  const revision = await revisionOf(ctx, row.surveyId, row.surveyRevision);
  const opened = row.inScope !== null && row.reachable !== null;
  const reasons: readonly { reason: UnreachableReason | null; count: number }[] = opened
    ? await ctx.tx.select({ reason: climateRoundAudience.reason, count: sql<number>`count(*)::int` }).from(climateRoundAudience)
        .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, row.id)))
        .groupBy(climateRoundAudience.reason)
    : [];
  const groups = await ctx.tx.select().from(climateReportingGroup)
    .where(and(eq(climateReportingGroup.organizationId, ctx.organization.id), eq(climateReportingGroup.roundId, row.id)));
  const names = groups.length > 0 ? await unitNames(ctx, LocalDate.min(climateToday(ctx), row.shareOn)) : new Map<Id, string>();
  let answered: PublishedCount | null = null;
  if (row.collectionId && row.identityMode === 'anonymous' && (row.state === 'released' || row.state === 'insufficient')) {
    const release = await readRelease(ctx, { collectionId: row.collectionId, view: 'total' });
    answered = release.cells[0]?.answered ?? null;
  }
  const exact = answered && 'exact' in answered ? answered.exact : null;
  return {
    id: row.id,
    suggestionWindow: row.suggestionMonth !== null,
    surveyId: row.surveyId,
    surveyKind: survey.kind,
    title: revision?.content.title ?? survey.content.title,
    surveyRevision: row.surveyRevision,
    minutes: revision?.minutes ?? 0,
    seriesId: row.seriesId,
    comparisonRoundId: row.comparisonRoundId,
    shareReportingGroup: row.shareReportingGroup,
    identityMode: row.identityMode,
    audienceVersionId: row.audienceVersionId,
    dimensions: row.dimensions,
    unitLevel: row.unitLevel,
    opensAt: row.opensAt,
    closesAt: row.closesAt,
    shareOn: row.shareOn,
    state: row.state,
    minimum: row.minimum,
    totalOnly: row.totalOnly,
    coverage: opened ? coverageOf(row.inScope!, row.reachable!) : null,
    notReachable: opened
      ? { noUser: reasons.find(entry => entry.reason === 'no_user')?.count ?? 0, fatigue: reasons.find(entry => entry.reason === 'fatigue')?.count ?? 0 }
      : null,
    groups: groupViews(groups.map(group => ({ id: group.id, unitTop: group.unitTopId, members: group.members, residual: group.residual, admitted: group.admitted })), names),
    answered,
    participation: exact !== null && row.reachable ? participationOf(exact, row.reachable) : null,
    version: row.version,
  };
});

export interface RoundListItem {
  readonly id: Id;
  readonly state: RoundState;
  readonly identityMode: RoundIdentityMode;
  readonly seriesId: Id | null;
  readonly opensAt: Instant;
  readonly closesAt: Instant;
  readonly shareOn: LocalDate;
  readonly surveyRevision: number;
  readonly coverage: Coverage | null;
}

export const surveyRounds = defineQuery('climate.surveyRounds', async (ctx, input: { surveyId: Id }): Promise<readonly RoundListItem[]> => {
  requirePermission(ctx, CLIMATE_VIEW);
  const rows = await ctx.tx.select().from(climateRound)
    .where(and(eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.surveyId, input.surveyId)))
    .orderBy(desc(climateRound.opensAt));
  return rows.map(row => ({
    id: row.id,
    state: row.state,
    identityMode: row.identityMode,
    seriesId: row.seriesId,
    opensAt: row.opensAt,
    closesAt: row.closesAt,
    shareOn: row.shareOn,
    surveyRevision: row.surveyRevision,
    coverage: row.inScope !== null && row.reachable !== null ? coverageOf(row.inScope, row.reachable) : null,
  }));
});

export interface Invitation {
  readonly admissionId: Id;
  readonly roundId: Id;
  readonly kind: SurveyKind;
  readonly title: LocalizedText;
  readonly purpose: LocalizedText;
  readonly minutes: number;
  readonly identityMode: RoundIdentityMode;
  /** The minimum group size the promise states. */
  readonly minimum: number | null;
  readonly closesAt: Instant;
  readonly shareOn: LocalDate;
  /** Copy keys of the notes the viewer's countries add to a survey's introduction (`climate.surveyNotes`). */
  readonly introNoteKeys: readonly string[];
  readonly planLine: { readonly completed: number; readonly notPursued: number } | null;
}

export const myInvitations = defineQuery('climate.myInvitations', async (ctx, _input: Record<string, never>): Promise<readonly Invitation[]> => {
  const waiting = await myAdmissions(ctx, {});
  if (waiting.length === 0) return [];
  const rows = await ctx.tx.select({ audience: climateRoundAudience, round: climateRound, survey: { kind: climateSurvey.kind } }).from(climateRoundAudience)
    .innerJoin(climateRound, and(eq(climateRound.organizationId, climateRoundAudience.organizationId), eq(climateRound.id, climateRoundAudience.roundId)))
    .innerJoin(climateSurvey, and(eq(climateSurvey.organizationId, climateRound.organizationId), eq(climateSurvey.id, climateRound.surveyId)))
    .where(and(
      eq(climateRoundAudience.organizationId, ctx.organization.id),
      inArray(climateRoundAudience.admissionId, waiting.map(admission => admission.id)),
      eq(climateRound.state, 'open'),
    ))
    .orderBy(climateRound.closesAt);
  const invitations: Invitation[] = [];
  const introNoteKeys = rows.length === 0 ? [] : await introNotes(ctx);
  for (const { audience, round, survey } of rows) {
    const revision = await revisionOf(ctx, round.surveyId, round.surveyRevision);
    if (!revision || !audience.admissionId) continue;
    invitations.push({
      admissionId: audience.admissionId,
      roundId: round.id,
      kind: survey.kind,
      title: revision.content.title,
      purpose: revision.content.purpose,
      minutes: revision.minutes,
      identityMode: round.identityMode,
      minimum: round.minimum,
      closesAt: round.closesAt,
      shareOn: round.shareOn,
      introNoteKeys,
      planLine: await invitationPlanLine(ctx, round),
    });
  }
  return invitations;
});
