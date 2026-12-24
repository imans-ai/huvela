/**
 * What onboarding shows:
 *
 * - `onboarding(ctx, { journeyId })`: the onboarding records of one Journey as the viewer may see
 *   them: the First-day Brief, the Buddy, the Check-ins with their attention points and the Trial
 *   Reviews of the relationship, with what the viewer may do. The newcomer sees the brief once it
 *   is released, their Check-ins with both sides' notes, and no Trial Review; the manager sees
 *   everything and acts; the buddy sees the brief and nothing of the Check-ins; HR reads through
 *   the access module under `huvela.journeys.view` (the notes only with `performance`).
 * - `trialReviews(ctx, { state? })`: HR's worklist of Trial Reviews, the soonest term end first,
 *   with the day a decision is due (three days before the end).
 * - `myOnboardings(ctx)`: the onboarding Journeys the viewer takes part in as newcomer, manager or
 *   buddy, for "My journey" and "Team journeys".
 *
 * A viewer who takes no part and is not HR over the relationship gets `not_found`.
 */
import { type SQL, and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { primaryReference } from '../engine/domain/model';
import type { JourneyRow } from '../engine/journeys';
import { JOURNEYS_MANAGE, JOURNEYS_VIEW, SELF_USE, TEAM_USE, journeysToday, noPermission } from '../engine/kinds';
import { journeysJourney, journeysJourneyRole } from '../engine/schema';
import { type BriefRow, briefOf, onboardingJourney } from './briefs';
import { type CheckInRow, checkInsOfJourney, dueOf } from './check-ins';
import {
  type AttentionState, type CheckInState, type SkipReason, type TrialOutcome, type TrialReviewState, DEFAULT_MILESTONES, TRIAL_REVIEW_STATES, trialReviewDays,
} from './domain/model';
import { BUDDY_ROLE, briefKind, checkInKind, notFound, teamJourneyPage, trialReviewKind } from './kinds';
import { type TrialResultEvidence, trialResultsPort } from './ports';
import { journeysAttentionPoint, journeysBrief, journeysCheckIn, journeysTrialReview } from './schema';
import { type Standing, buddyOf, hrReaches, managesOn, standingOn, subjectOf } from './standing';
import { type TrialReviewRow, reviewsOfRelationships } from './trial-reviews';

const anchorsOf = (table: typeof journeysBrief | typeof journeysCheckIn | typeof journeysTrialReview) => ({
  person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId,
});

const REQUIRED_MILESTONES: readonly number[] = [DEFAULT_MILESTONES[1], DEFAULT_MILESTONES[3]];

export interface BriefView {
  readonly id: Id;
  readonly arrivalTime: string | null;
  readonly timeZone: string | null;
  readonly place: string | null;
  readonly link: string | null;
  readonly contactPersonId: Id | null;
  readonly contactName: string | null;
  readonly contactNote: string | null;
  readonly whatToBring: string | null;
  readonly agenda: string | null;
  readonly support: string | null;
  readonly savedAt: string | null;
  readonly releasedAt: string | null;
  readonly version: number;
}

export interface AttentionPointView {
  readonly id: Id;
  readonly topic: string;
  readonly note: string;
  readonly followUpOn: LocalDate | null;
  readonly state: AttentionState;
}

export interface CheckInView {
  readonly id: Id;
  readonly milestone: number;
  /** The default template asks 30 and 90 days; 7 and 60 are optional. */
  readonly required: boolean;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  readonly state: CheckInState | null;
  readonly heldOn: LocalDate | null;
  readonly skipReason: SkipReason | null;
  readonly skipNote: string | null;
  readonly managerNotes: string | null;
  readonly newcomerNotes: string | null;
  /** The viewer may not read the notes (HR without `performance`): shown as hidden, never as empty. */
  readonly notesHidden: boolean;
  readonly attentionPoints: readonly AttentionPointView[];
  readonly version: number;
}

export interface TrialReviewView {
  readonly performanceEvidence: TrialResultEvidence | null;
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly termEnd: LocalDate;
  readonly sequence: number;
  readonly state: TrialReviewState;
  /** Three days before the end: when HR is escalated if nothing was decided. */
  readonly decideBy: LocalDate;
  readonly recommendation: TrialOutcome | null;
  readonly extendTo: LocalDate | null;
  readonly recommendationNote: string | null;
  readonly recommendedAt: string | null;
  readonly approvalCaseId: Id | null;
  readonly outcome: TrialOutcome | null;
  readonly decidedAt: string | null;
  readonly movementId: Id | null;
  readonly escalated: boolean;
  /** The onboarding Journey of the relationship, when there is one. */
  readonly journeyId: Id | null;
  readonly link: string | null;
  readonly version: number;
}

export interface OnboardingView {
  readonly journeyId: Id;
  readonly state: JourneyRow['state'];
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly startDate: LocalDate | null;
  readonly as: 'subject' | 'manager' | 'buddy' | 'hr';
  /** `null`: no brief yet, or (for the newcomer) not released yet. */
  readonly brief: BriefView | null;
  readonly buddy: { readonly personId: Id; readonly name: string | null } | null;
  /** `null`: the viewer may not see Check-ins (the buddy). */
  readonly checkIns: readonly CheckInView[] | null;
  /** `null`: the viewer may not see Trial Reviews (the newcomer, the buddy). */
  readonly trialReviews: readonly TrialReviewView[] | null;
  readonly may: {
    readonly editBrief: boolean;
    readonly chooseBuddy: boolean;
    readonly holdCheckIns: boolean;
    readonly writeOwnNotes: boolean;
    readonly recommend: boolean;
  };
  readonly version: number;
}

async function namesOf(ctx: OperationContext, ids: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const unique = [...new Set(ids.filter((id): id is Id => id !== null))];
  return unique.length === 0 ? new Map() : people(ctx).displayNames(ctx, { personIds: unique, purpose: 'everyday' });
}

function briefView(row: Partial<BriefRow> & { id: Id }, names: ReadonlyMap<Id, string>): BriefView {
  return {
    id: row.id,
    arrivalTime: row.arrivalTime ?? null,
    timeZone: row.timeZone ?? null,
    place: row.place ?? null,
    link: row.link ?? null,
    contactPersonId: row.contactPersonId ?? null,
    contactName: row.contactPersonId ? names.get(row.contactPersonId) ?? null : null,
    contactNote: row.contactNote ?? null,
    whatToBring: row.whatToBring ?? null,
    agenda: row.agenda ?? null,
    support: row.support ?? null,
    savedAt: row.savedAt ?? null,
    releasedAt: row.releasedAt ?? null,
    version: row.version ?? 1,
  };
}

/** HR's read of a brief, through the access module (class `directory`). */
async function briefForHr(ctx: OperationContext, journeyId: Id): Promise<(Partial<BriefRow> & { id: Id }) | null> {
  const rows = await readWithAccess(ctx, {
    capability: JOURNEYS_VIEW,
    subjectKind: briefKind,
    subject: anchorsOf(journeysBrief),
    tables: journeysBrief,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(journeysBrief), ...select }).from(journeysBrief)
      .where(and(eq(journeysBrief.organizationId, ctx.organization.id), eq(journeysBrief.journeyId, journeyId), where)),
  });
  return rows[0] ?? null;
}

type CheckInRead = Partial<CheckInRow> & { id: Id; accessHidden?: readonly string[] };

/** HR's read of Check-ins, through the access module: the notes need `performance`. */
async function checkInsForHr(ctx: OperationContext, journeyId: Id): Promise<CheckInRead[]> {
  const rows = await readWithAccess(ctx, {
    capability: JOURNEYS_VIEW,
    subjectKind: checkInKind,
    subject: anchorsOf(journeysCheckIn),
    tables: journeysCheckIn,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(journeysCheckIn), ...select }).from(journeysCheckIn)
      .where(and(eq(journeysCheckIn.organizationId, ctx.organization.id), eq(journeysCheckIn.journeyId, journeyId), where))
      .orderBy(journeysCheckIn.milestone),
  });
  return [...rows];
}

async function pointsOf(ctx: OperationContext, checkInIds: readonly Id[]) {
  if (checkInIds.length === 0) return [];
  return ctx.tx.select().from(journeysAttentionPoint)
    .where(and(eq(journeysAttentionPoint.organizationId, ctx.organization.id), inArray(journeysAttentionPoint.checkInId, [...checkInIds])))
    .orderBy(journeysAttentionPoint.createdAt);
}

async function checkInViews(ctx: OperationContext, journey: JourneyRow, rows: readonly CheckInRead[]): Promise<CheckInView[]> {
  const today = journeysToday(ctx);
  const readable = rows.filter(row => !(row.accessHidden ?? []).includes('managerNotes')).map(row => row.id);
  const points = await pointsOf(ctx, readable);
  return rows.map((row) => {
    const milestone = row.milestone ?? 0;
    const dueOn = dueOf(journey, milestone);
    const notesHidden = (row.accessHidden ?? []).includes('managerNotes');
    return {
      id: row.id,
      milestone,
      required: REQUIRED_MILESTONES.includes(milestone),
      dueOn,
      overdue: row.state === 'scheduled' && journey.state === 'open' && dueOn !== null && LocalDate.compare(dueOn, today) < 0,
      state: row.state ?? null,
      heldOn: row.heldOn ?? null,
      skipReason: row.skipReason ?? null,
      skipNote: notesHidden ? null : row.skipNote ?? null,
      managerNotes: notesHidden ? null : row.managerNotes ?? null,
      newcomerNotes: notesHidden ? null : row.newcomerNotes ?? null,
      notesHidden,
      attentionPoints: points.filter(point => point.checkInId === row.id).map(point => ({ id: point.id, topic: point.topic, note: point.note, followUpOn: point.followUpOn, state: point.state })),
      version: row.version ?? 1,
    };
  });
}

/** HR's read of Trial Reviews, through the access module (class `employment`). */
async function reviewsForHr(ctx: OperationContext, where: readonly SQL[]): Promise<(Partial<TrialReviewRow> & { id: Id })[]> {
  const rows = await readWithAccess(ctx, {
    capability: JOURNEYS_VIEW,
    subjectKind: trialReviewKind,
    subject: anchorsOf(journeysTrialReview),
    tables: journeysTrialReview,
    query: ({ where: reach, select }) => ctx.tx.select({ ...getTableColumns(journeysTrialReview), ...select }).from(journeysTrialReview)
      .where(and(eq(journeysTrialReview.organizationId, ctx.organization.id), reach, ...where))
      .orderBy(journeysTrialReview.termEnd)
      .limit(300),
  });
  return rows.filter(row => row.accessHidden.length === 0);
}

async function reviewViews(ctx: OperationContext, rows: readonly (Partial<TrialReviewRow> & { id: Id })[]): Promise<TrialReviewView[]> {
  const relationshipIds = [...new Set(rows.map(row => row.relationshipId).filter((id): id is Id => id !== undefined))];
  const journeys = relationshipIds.length === 0
    ? []
    : await ctx.tx.select({ id: journeysJourney.id, relationshipId: journeysJourney.relationshipId, state: journeysJourney.state }).from(journeysJourney)
        .where(and(eq(journeysJourney.organizationId, ctx.organization.id), eq(journeysJourney.kind, 'onboarding'), inArray(journeysJourney.relationshipId, relationshipIds)));
  const names = await namesOf(ctx, rows.map(row => row.personId ?? null));
  return Promise.all(rows.map(async (row) => {
    const journey = journeys.find(item => item.relationshipId === row.relationshipId && item.state !== 'cancelled') ?? null;
    const termEnd = row.termEnd!;
    const sequence = row.sequence ?? 1;
    return {
      id: row.id,
      relationshipId: row.relationshipId!,
      personId: row.personId!,
      personName: names.get(row.personId!) ?? null,
      termEnd,
      sequence,
      performanceEvidence: await trialResultsPort()?.find(ctx, { relationshipId: row.relationshipId!, termEnd, sequence }) ?? null,
      state: row.state ?? 'open',
      decideBy: trialReviewDays(termEnd).escalatesOn,
      recommendation: row.recommendation ?? null,
      extendTo: row.extendTo ?? null,
      recommendationNote: row.recommendationNote ?? null,
      recommendedAt: row.recommendedAt ?? null,
      approvalCaseId: row.approvalCaseId ?? null,
      outcome: row.outcome ?? null,
      decidedAt: row.decidedAt ?? null,
      movementId: row.movementId ?? null,
      escalated: (row.escalatedAt ?? null) !== null,
      journeyId: journey?.id ?? null,
      link: journey ? teamJourneyPage(journey.id) : null,
      version: row.version ?? 1,
    };
  }));
}

function asOf(standing: Standing): OnboardingView['as'] | null {
  if (standing.subject) return 'subject';
  if (standing.manager) return 'manager';
  if (standing.hr) return 'hr';
  if (standing.buddy) return 'buddy';
  return null;
}

export const onboarding = defineQuery('journeys.onboarding', async (ctx, input: { journeyId: Id }): Promise<OnboardingView> => {
  if (!ctx.can(SELF_USE) && !ctx.can(TEAM_USE) && !ctx.can(JOURNEYS_VIEW)) throw noPermission(SELF_USE);
  const journey = await onboardingJourney(ctx, input.journeyId);
  const standing = await standingOn(ctx, journey, { capability: JOURNEYS_VIEW, classes: ['employment'] });
  const as = asOf(standing);
  // A proposed Journey is HR's alone, as the engine shows it.
  if (!as || (journey.state === 'proposed' && as !== 'hr')) throw notFound('journey');
  const participant = as === 'subject' || as === 'manager';
  const brief = as === 'hr' ? await briefForHr(ctx, journey.id) : await briefOf(ctx, journey.id);
  const shownBrief = brief && (as !== 'subject' || brief.releasedAt) ? brief : null;
  const checkIns = as === 'buddy' ? null : participant ? await checkInsOfJourney(ctx, journey.id) : await checkInsForHr(ctx, journey.id);
  const reviews = as === 'manager'
    ? await reviewsOfRelationships(ctx, [journey.relationshipId])
    : as === 'hr' ? await reviewsForHr(ctx, [eq(journeysTrialReview.relationshipId, journey.relationshipId)]) : null;
  const buddyId = await buddyOf(ctx, journey.id);
  const names = await namesOf(ctx, [journey.personId, buddyId, shownBrief?.contactPersonId ?? null]);
  const running = journey.state === 'open';
  const writer = as === 'manager' || (as === 'hr' && ctx.can(JOURNEYS_MANAGE));
  return {
    journeyId: journey.id,
    state: journey.state,
    relationshipId: journey.relationshipId,
    personId: journey.personId,
    personName: names.get(journey.personId) ?? null,
    startDate: journey.referenceDates[primaryReference(journey.kind)] ?? null,
    as,
    brief: shownBrief ? briefView(shownBrief, names) : null,
    buddy: buddyId ? { personId: buddyId, name: names.get(buddyId) ?? null } : null,
    checkIns: checkIns ? await checkInViews(ctx, journey, checkIns) : null,
    trialReviews: reviews ? await reviewViews(ctx, reviews) : null,
    may: {
      editBrief: running && writer,
      chooseBuddy: running && writer,
      holdCheckIns: running && (as === 'manager' || (as === 'hr' && ctx.can(JOURNEYS_MANAGE) && await hrReaches(ctx, { capability: JOURNEYS_MANAGE, subject: subjectOf(journey), classes: ['performance'] }))),
      writeOwnNotes: running && as === 'subject',
      recommend: as === 'manager' || (as === 'hr' && ctx.can(JOURNEYS_MANAGE)),
    },
    version: journey.version,
  };
});

export interface TrialReviewFilters {
  readonly state?: TrialReviewState | null;
}

export const trialReviews = defineQuery('journeys.trialReviews', async (ctx, input: TrialReviewFilters): Promise<TrialReviewView[]> => {
  if (!ctx.can(JOURNEYS_VIEW)) throw noPermission(JOURNEYS_VIEW);
  const state = input.state && (TRIAL_REVIEW_STATES as readonly string[]).includes(input.state) ? input.state : null;
  const rows = await reviewsForHr(ctx, state ? [eq(journeysTrialReview.state, state)] : [inArray(journeysTrialReview.state, ['open', 'recommended'])]);
  return reviewViews(ctx, rows);
});

/** An onboarding the viewer takes part in. */
export interface MyOnboarding {
  readonly journeyId: Id;
  readonly as: 'subject' | 'manager' | 'buddy';
  readonly personName: string | null;
  readonly startDate: LocalDate | null;
}

export const myOnboardings = defineQuery('journeys.myOnboardings', async (ctx, _input: Record<string, never>): Promise<MyOnboarding[]> => {
  if (!ctx.can(SELF_USE) && !ctx.can(TEAM_USE)) throw noPermission(SELF_USE);
  const me = await linkedPersonOf(ctx);
  const self = ctx.can(SELF_USE);
  const team = ctx.can(TEAM_USE);
  if (me === null) return [];
  const rows = await ctx.tx.select().from(journeysJourney)
    .where(and(eq(journeysJourney.organizationId, ctx.organization.id), eq(journeysJourney.kind, 'onboarding'), eq(journeysJourney.state, 'open')))
    .limit(500);
  const held = await ctx.tx.select({ journeyId: journeysJourneyRole.journeyId }).from(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.holderPersonId, me), eq(journeysJourneyRole.role, BUDDY_ROLE)));
  const buddyOn = new Set(held.map(item => item.journeyId));
  const today = journeysToday(ctx);
  const found: { row: JourneyRow; as: MyOnboarding['as'] }[] = [];
  for (const row of rows) {
    const start = row.referenceDates[primaryReference(row.kind)];
    if (row.personId === me) {
      if (self) found.push({ row, as: 'subject' });
    }
    else if (team && await managesOn(ctx, { personId: me, relationshipId: row.relationshipId, days: start ? [today, start] : [today] })) found.push({ row, as: 'manager' });
    else if (self && buddyOn.has(row.id)) found.push({ row, as: 'buddy' });
  }
  const names = await namesOf(ctx, found.map(item => item.row.personId));
  return found.map(({ row, as }) => ({
    journeyId: row.id, as, personName: names.get(row.personId) ?? null, startDate: row.referenceDates[primaryReference(row.kind)] ?? null,
  }));
});
