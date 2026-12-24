/**
 * The reads of Candidacies, each built through the area's reach (`access.ts`) and role projection
 * (`sight.ts`), so a confidential Opening's candidates, a restricted selection record and what a
 * role must not see never leave the server:
 *
 * - `board(ctx, { openingId })`: the pipeline of an Opening by stage, cards in order of arrival
 *   (never by a score, ADR 0073), with the counts, the closed and not-informed totals, and what the
 *   viewer may do (the move form's stages and close reasons). Each card carries its flags (on hold,
 *   waiting for the candidate) and its stage clock; a hold's reason only for recruiters.
 * - `candidacyList(ctx, { openingId, state?, stageId?, notInformed?, overdue?, search? })`: the same
 *   Candidacies as a list, the board's twin; `overdue` keeps those past their running clock.
 * - `candidacy(ctx, { id })`: the candidate record: identity (or the number), contacts for
 *   recruiters, stage, outcome and reason by role, the timeline, notes by visibility, Messages for
 *   recruiters, submissions, earlier Candidacies for recruiters, and the actions.
 * - `personHistory(ctx, { personId })`: the Person's Candidacies a recruiter reaches (the Person
 *   Record's "Selection history" and the candidate record's history); nothing for anyone else.
 * - `myCandidacies(ctx)`: the viewer's own Candidacies with a simplified status (For me).
 * - `toReview(ctx)`: the hiring manager's lens: Candidacies of their Openings waiting at a
 *   screening or decision stage.
 */
import { type SQL, and, asc, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import type { CloseOutcome, ReasonClass, StageKind } from '../configuration/domain/model';
import { closeReasons } from '../configuration/close-reasons';
import { groupErrors } from '../configuration/errors';
import { CONFIDENTIAL_VIEW, PARTICIPATE, RECRUITING_MANAGE, RECRUITING_VIEW, recruitingToday } from '../configuration/kinds';
import { type MessageView, messageRows, messageViews, notInformedWhere } from '../messages/messages';
import { type OpeningRow, type StageRow, findOpening, liveStages } from '../openings/openings';
import { recruitingOpening, recruitingOpeningStage } from '../openings/schema';
import { inGrants, involvedOpenings } from '../openings/visibility';
import { isFilled } from '../requisitions/domain/slots';
import { slotsOf } from '../requisitions/requisitions';
import { covers, grantScopes } from '../requisitions/scope';
import { type CvView, currentCvs, profilesOf } from '../talent/profile';
import { type CandidacyRow, type ReachedCandidacy, reachedCandidacies, reachedCandidacy } from './access';
import { type StageClock, stageClocks } from './clocks';
import { type CandidacyOrigin, type CloseInitiator, type NoteVisibility, type OwnStatus, type Sight, type TransitionEvent, type ViewerRole, ownStatus } from './domain/model';
import { candidacyKind } from './kinds';
import { candidateContacts, candidateRehireAdvice, type CandidateContacts, type RehireAdvice } from './ports';
import { recruitingCandidacy, recruitingCandidacyNote, recruitingCandidacySubmission, recruitingCandidacyTransition, recruitingRequirementFlag } from './schema';
import { furthestKinds, sightsOf } from './sight';

const { notFound, noPermission } = groupErrors('candidacies');

/** The stages a screening hiring manager reviews (`toReview`). */
const REVIEW_KINDS: readonly StageKind[] = ['screening', 'decision'];

export interface CandidacyCard {
  readonly id: Id;
  readonly number: number;
  /** `null` while the identity is hidden from the viewer: show "Candidate {number}". */
  readonly name: string | null;
  readonly stageId: Id;
  readonly stageKind: StageKind | null;
  readonly state: CandidacyRow['state'];
  readonly outcome: CloseOutcome | null;
  readonly origin: CandidacyOrigin;
  readonly arrivedAt: Instant;
  readonly stageEnteredAt: Instant;
  /** Calendar days in the current stage. */
  readonly daysInStage: number;
  /** Rejected and nobody informed (recruiters only; `false` for anyone else). */
  readonly notInformed: boolean;
  readonly flags: CandidacyFlags;
  readonly requirementFlags: readonly { readonly id: Id; readonly requirement: string }[];
  /** The stage clock of an active Candidacy; `null` once closed. */
  readonly clock: StageClock | null;
  readonly version: number;
}

/** The flags of a Candidacy: each pauses its stage clock. */
export interface CandidacyFlags {
  readonly onHold: boolean;
  readonly holdSince: Instant | null;
  /** Why it is on hold: recruiters only (`null` for anyone else). */
  readonly holdReason: string | null;
  readonly holdReviewOn: LocalDate | null;
  readonly waiting: boolean;
  readonly waitingSince: Instant | null;
}

const flagsOf = (row: CandidacyRow, role: ViewerRole): CandidacyFlags => ({
  onHold: row.holdSince !== null,
  holdSince: row.holdSince,
  holdReason: role === 'recruiter' ? row.holdReason : null,
  holdReviewOn: row.holdReviewOn,
  waiting: row.waitingSince !== null,
  waitingSince: row.waitingSince,
});

export interface CloseReasonChoice {
  readonly id: Id;
  readonly code: string;
  readonly name: string | null;
  readonly outcome: CloseOutcome;
  readonly reasonClass: ReasonClass;
  readonly requiresNote: boolean;
}

export interface BoardStage {
  readonly id: Id;
  readonly kind: StageKind;
  readonly name: string;
  readonly count: number;
}

export interface BoardView {
  readonly opening: { readonly id: Id; readonly number: string; readonly title: string; readonly state: OpeningRow['state']; readonly confidential: boolean; readonly takesMoves: boolean };
  readonly stages: readonly BoardStage[];
  /** Active Candidacies, by stage and order of arrival. */
  readonly cards: readonly CandidacyCard[];
  readonly closed: { readonly count: number; readonly notInformed: number };
  /** The viewer runs this selection: moves, closes, adds candidates, writes Messages. */
  readonly canManage: boolean;
  /** The viewer's role over this Opening's Candidacies. */
  readonly viewerRole: ViewerRole | null;
  /** For the move and close forms; empty unless `canManage`. */
  readonly closeReasons: readonly CloseReasonChoice[];
}

const daysSince = (instant: Instant, today: LocalDate) => Math.max(0, LocalDate.daysBetween(Instant.inZone(instant, TimeZone.utc).date, today));

/** Whether the viewer reaches the Opening (a Grant or its team); `not_found` otherwise. */
async function reachedOpening(ctx: OperationContext, openingId: Id): Promise<{ row: OpeningRow; granted: boolean }> {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const granted = await inGrants(ctx, openingId);
  if (!granted && !(await involvedOpenings(ctx, [openingId])).has(openingId)) throw notFound('opening');
  return { row: await findOpening(ctx, openingId), granted };
}

/** Whether the viewer runs this Opening's selection: `huvela.recruiting.manage` inside a Grant over it. */
async function runs(ctx: OperationContext, opening: OpeningRow): Promise<boolean> {
  if (!ctx.can(RECRUITING_MANAGE)) return false;
  if (!covers(await grantScopes(ctx, RECRUITING_MANAGE), opening)) return false;
  return !opening.confidential || covers(await grantScopes(ctx, CONFIDENTIAL_VIEW), opening);
}

async function notInformedIds(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (ids.length === 0) return new Set();
  const rows = await ctx.tx.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), inArray(recruitingCandidacy.id, [...ids]), notInformedWhere(ctx)));
  return new Set(rows.map(row => row.id));
}

async function stagesById(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, StageRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(recruitingOpeningStage)
    .where(and(eq(recruitingOpeningStage.organizationId, ctx.organization.id), inArray(recruitingOpeningStage.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

/** Cards of reached Candidacies, with names only where the viewer's sight shows them. */
async function cardsOf(ctx: OperationContext, reached: readonly ReachedCandidacy[]): Promise<{ cards: CandidacyCard[]; sights: ReadonlyMap<Id, Sight> }> {
  const sights = await sightsOf(ctx, reached);
  const named = reached.filter(item => sights.get(item.row.id)?.name).map(item => item.row.personId);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(named)], purpose: 'everyday' });
  const stages = await stagesById(ctx, reached.map(item => item.row.stageId));
  const uninformed = await notInformedIds(ctx, reached.filter(item => item.role === 'recruiter').map(item => item.row.id));
  const clocks = await stageClocks(ctx, reached.map(item => item.row));
  const recruiterIds = reached.filter(item => item.granted && item.role === 'recruiter').map(item => item.row.id);
  const pending = recruiterIds.length
    ? await ctx.tx.select({ id: recruitingRequirementFlag.id, candidacyId: recruitingRequirementFlag.candidacyId, rule: recruitingRequirementFlag.rule })
        .from(recruitingRequirementFlag).where(and(eq(recruitingRequirementFlag.organizationId, ctx.organization.id),
          eq(recruitingRequirementFlag.state, 'open'), inArray(recruitingRequirementFlag.candidacyId, recruiterIds)))
    : [];
  const today = recruitingToday(ctx);
  const cards = reached.map(({ row, role }) => ({
    id: row.id,
    number: row.number,
    name: sights.get(row.id)?.name ? names.get(row.personId) ?? null : null,
    stageId: row.stageId,
    stageKind: stages.get(row.stageId)?.kind ?? null,
    state: row.state,
    outcome: row.outcome,
    origin: row.origin,
    arrivedAt: row.createdAt,
    stageEnteredAt: row.stageEnteredAt,
    daysInStage: daysSince(row.stageEnteredAt, today),
    notInformed: uninformed.has(row.id),
    flags: flagsOf(row, role),
    requirementFlags: pending.filter(flag => flag.candidacyId === row.id).map(flag => ({ id: flag.id, requirement: flag.rule.criterion })),
    clock: clocks.get(row.id) ?? null,
    version: row.version,
  }));
  cards.sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt) || a.number - b.number);
  return { cards, sights };
}

const reasonChoices = async (ctx: OperationContext): Promise<CloseReasonChoice[]> => (await closeReasons(ctx))
  .filter(reason => reason.active)
  .map(reason => ({ id: reason.id, code: reason.code, name: reason.name, outcome: reason.outcome, reasonClass: reason.reasonClass, requiresNote: reason.requiresNote }));

/** The pipeline of an Opening, by stage. */
export const board = defineQuery('recruiting.board', async (ctx, input: { openingId: Id }): Promise<BoardView> => {
  const { row: opening } = await reachedOpening(ctx, input.openingId);
  const stages = await liveStages(ctx, [opening.id]);
  const reached = await reachedCandidacies(ctx, eq(recruitingCandidacy.openingId, opening.id));
  const active = reached.filter(item => item.row.state === 'active');
  const { cards } = await cardsOf(ctx, active);
  const closed = reached.filter(item => item.row.state === 'closed');
  const uninformed = await notInformedIds(ctx, closed.filter(item => item.role === 'recruiter').map(item => item.row.id));
  const manage = await runs(ctx, opening);
  const filled = isFilled(await slotsOf(ctx, [opening.requisitionId]));
  return {
    opening: {
      id: opening.id,
      number: opening.number,
      title: opening.title,
      state: opening.state,
      confidential: opening.confidential,
      takesMoves: (opening.state === 'open' || opening.state === 'paused') && !filled,
    },
    stages: stages.map(stage => ({ id: stage.id, kind: stage.kind, name: stage.name, count: cards.filter(card => card.stageId === stage.id).length })),
    cards,
    closed: { count: closed.length, notInformed: uninformed.size },
    canManage: manage,
    viewerRole: reached[0]?.role ?? (manage ? 'recruiter' : null),
    closeReasons: manage ? await reasonChoices(ctx) : [],
  };
});

export interface CandidacyListFilter {
  readonly openingId: Id;
  /** Default `active`. */
  readonly state?: 'active' | 'closed' | 'all' | null;
  readonly stageId?: Id | null;
  readonly notInformed?: boolean | null;
  /** Only active Candidacies whose running stage clock is past the stage's expected days. */
  readonly overdue?: boolean | null;
  readonly search?: string | null;
}

export interface CandidacyLine extends CandidacyCard {
  readonly closeReason: { readonly code: string; readonly name: string | null } | null;
  readonly closedAt: Instant | null;
}

/** The Candidacies of an Opening as a list: the board's twin, with the closed ones too. */
export const candidacyList = defineQuery('recruiting.candidacyList', async (ctx, input: CandidacyListFilter): Promise<CandidacyLine[]> => {
  await reachedOpening(ctx, input.openingId);
  const state = input.state ?? 'active';
  const reached = await reachedCandidacies(ctx, and(
    eq(recruitingCandidacy.openingId, input.openingId),
    state === 'all' ? undefined : eq(recruitingCandidacy.state, state),
    input.stageId ? eq(recruitingCandidacy.stageId, input.stageId) : undefined,
    input.notInformed ? notInformedWhere(ctx) : undefined,
  ));
  const { cards, sights } = await cardsOf(ctx, reached);
  const reasons = new Map((await closeReasons(ctx)).map(reason => [reason.id, reason]));
  const rows = new Map(reached.map(item => [item.row.id, item.row]));
  const search = input.search?.trim().toLocaleLowerCase() ?? '';
  return cards
    .filter(card => search === '' || (card.name ?? '').toLocaleLowerCase().includes(search) || String(card.number) === search)
    .filter(card => !input.overdue || (card.clock?.status === 'running' && card.clock.overdue))
    .map((card) => {
      const row = rows.get(card.id)!;
      const reason = row.closeReasonId && sights.get(card.id)?.closeReason ? reasons.get(row.closeReasonId) ?? null : null;
      return { ...card, closeReason: reason ? { code: reason.code, name: reason.name } : null, closedAt: row.closedAt };
    });
});

export interface TransitionView {
  readonly event: TransitionEvent;
  readonly at: Instant;
  readonly from: { readonly kind: StageKind; readonly name: string | null } | null;
  readonly to: { readonly kind: StageKind; readonly name: string | null } | null;
  readonly outcome: CloseOutcome | null;
  /** The close reason's code, where the viewer sees reasons. */
  readonly reasonCode: string | null;
  /** The stated reason of a reopen, an override or a past hire (recruiters only). */
  readonly reason: string | null;
  readonly means: string | null;
  readonly warning: 'backward' | 'skip' | null;
}

export interface NoteView {
  readonly id: Id;
  readonly visibility: NoteVisibility;
  /** `null` once retracted. */
  readonly body: string | null;
  readonly retracted: boolean;
  readonly author: string | null;
  readonly mine: boolean;
  readonly at: Instant;
}

export interface EarlierCandidacy {
  readonly candidacyId: Id;
  readonly opening: { readonly id: Id; readonly number: string; readonly title: string };
  readonly arrivedAt: Instant;
  readonly closedAt: Instant | null;
  readonly furthestKind: StageKind | null;
  readonly state: CandidacyRow['state'];
  readonly outcome: CloseOutcome | null;
  readonly reasonCode: string | null;
}

export type CandidacyAction
  = | 'move'
    | 'close'
    | 'withdraw'
    | 'reopen'
    | 'past_hire'
    | 'note'
    | 'note_recruiters'
    | 'message'
    | 'cannot_inform'
    | 'edit_profile'
    | 'hold'
    | 'release'
    | 'wait'
    | 'stop_waiting';

export interface CandidacyDetail {
  readonly rehireAdvice: RehireAdvice | null;
  readonly id: Id;
  readonly number: number;
  readonly opening: { readonly id: Id; readonly number: string; readonly title: string; readonly state: OpeningRow['state']; readonly confidential: boolean };
  readonly person: { readonly id: Id; readonly name: string | null; readonly contacts: CandidateContacts | null };
  readonly viewerRole: ViewerRole;
  readonly sight: Sight;
  readonly state: CandidacyRow['state'];
  readonly outcome: CloseOutcome | null;
  readonly stage: { readonly id: Id; readonly kind: StageKind | null; readonly name: string | null };
  readonly stageEnteredAt: Instant;
  readonly flags: CandidacyFlags;
  /** The stage clock while active. */
  readonly clock: StageClock | null;
  readonly origin: CandidacyOrigin;
  readonly source: string | null;
  readonly closeReason: { readonly code: string; readonly name: string | null; readonly reasonClass: ReasonClass } | null;
  readonly closeNote: string | null;
  readonly closedBy: CloseInitiator | null;
  readonly closedAt: Instant | null;
  readonly notInformed: boolean;
  readonly cannotInformReason: string | null;
  readonly hiredRelationshipId: Id | null;
  readonly transitions: readonly TransitionView[];
  readonly notes: readonly NoteView[];
  /** `null` for anyone but recruiters. */
  readonly messages: readonly MessageView[] | null;
  readonly submissions: readonly { readonly number: number; readonly at: Instant; readonly cv: CvView | null }[];
  /** Earlier Candidacies of the Person (recruiters only); `null` for anyone else. */
  readonly history: readonly EarlierCandidacy[] | null;
  readonly stages: readonly { readonly id: Id; readonly kind: StageKind; readonly name: string }[];
  readonly closeReasons: readonly CloseReasonChoice[];
  readonly actions: readonly CandidacyAction[];
  readonly version: number;
}

function actionsOf(row: CandidacyRow, role: ViewerRole, manage: boolean, notInformed: boolean): CandidacyAction[] {
  const actions: CandidacyAction[] = ['note'];
  if (role === 'recruiter') actions.push('note_recruiters');
  if (!manage) return actions;
  actions.push('message', 'edit_profile');
  if (row.state === 'active') {
    actions.push('move', 'close', 'withdraw', 'past_hire');
    actions.push(row.holdSince === null ? 'hold' : 'release', row.waitingSince === null ? 'wait' : 'stop_waiting');
  }
  else if (row.outcome !== 'hired') {
    actions.push('reopen');
  }
  if (notInformed) actions.push('cannot_inform');
  return actions;
}

/** Earlier Candidacies of Persons a recruiter reaches, newest first. */
async function historyOf(ctx: OperationContext, reached: readonly ReachedCandidacy[]): Promise<EarlierCandidacy[]> {
  const mine = reached.filter(item => item.role === 'recruiter');
  if (mine.length === 0) return [];
  const furthest = await furthestKinds(ctx, mine.map(item => item.row.id));
  const reasons = new Map((await closeReasons(ctx)).map(reason => [reason.id, reason.code]));
  const openingIds = [...new Set(mine.map(item => item.row.openingId))];
  const openings = await ctx.tx.select().from(recruitingOpening).where(and(eq(recruitingOpening.organizationId, ctx.organization.id), inArray(recruitingOpening.id, openingIds)));
  return mine.map(({ row }) => {
    const opening = openings.find(item => item.id === row.openingId)!;
    return {
      candidacyId: row.id,
      opening: { id: opening.id, number: opening.number, title: opening.title },
      arrivedAt: row.createdAt,
      closedAt: row.closedAt,
      furthestKind: furthest.get(row.id) ?? null,
      state: row.state,
      outcome: row.outcome,
      reasonCode: row.closeReasonId ? reasons.get(row.closeReasonId) ?? null : null,
    };
  }).sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt));
}

/** The candidate record of one Candidacy, in the viewer's role. */
export const candidacy = defineQuery('recruiting.candidacy', async (ctx, input: { id: Id }): Promise<CandidacyDetail> => {
  const reached = await reachedCandidacy(ctx, input.id);
  const { row, role } = reached;
  const sight = (await sightsOf(ctx, [reached])).get(row.id)!;
  const opening = await findOpening(ctx, row.openingId);
  const stages = await liveStages(ctx, [opening.id]);
  const allStages = await stagesById(ctx, [row.stageId]);
  const me = await linkedPersonOf(ctx);
  const transitionRows = await ctx.tx.select().from(recruitingCandidacyTransition)
    .where(and(eq(recruitingCandidacyTransition.organizationId, ctx.organization.id), eq(recruitingCandidacyTransition.candidacyId, row.id)))
    .orderBy(asc(recruitingCandidacyTransition.at), asc(recruitingCandidacyTransition.createdAt));
  const stageNames = await stagesById(ctx, transitionRows.flatMap(item => [item.fromStageId, item.toStageId].filter((id): id is Id => id !== null)));
  const reasons = new Map((await closeReasons(ctx)).map(reason => [reason.id, reason]));
  const noteRows = await ctx.tx.select().from(recruitingCandidacyNote)
    .where(and(eq(recruitingCandidacyNote.organizationId, ctx.organization.id), eq(recruitingCandidacyNote.candidacyId, row.id)))
    .orderBy(asc(recruitingCandidacyNote.createdAt));
  const visibleNotes = noteRows.filter(note => (note.visibility === 'team' ? sight.teamNotes : sight.recruiterNotes) || (note.authorPersonId !== null && note.authorPersonId === me));
  const names = await people(ctx).displayNames(ctx, {
    personIds: [...new Set([...(sight.name ? [row.personId] : []), ...visibleNotes.flatMap(note => (note.authorPersonId ? [note.authorPersonId] : []))])],
    purpose: 'everyday',
  });
  const contacts = sight.contacts ? (await candidateContacts(ctx, [row.personId])).get(row.personId) ?? { emails: [], phones: [] } : null;
  const notInformed = role === 'recruiter' && (await notInformedIds(ctx, [row.id])).has(row.id);
  const submissions = await ctx.tx.select().from(recruitingCandidacySubmission)
    .where(and(eq(recruitingCandidacySubmission.organizationId, ctx.organization.id), eq(recruitingCandidacySubmission.candidacyId, row.id)))
    .orderBy(asc(recruitingCandidacySubmission.number));
  const [profile] = sight.cv ? await profilesOf(ctx, [row.personId]) : [];
  const currentCv = profile ? (await currentCvs(ctx, [profile])).get(profile.id) ?? null : null;
  const manage = reached.granted && await runs(ctx, opening);
  const earlier = sight.history
    ? (await historyOf(ctx, await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, row.personId)))).filter(item => item.candidacyId !== row.id)
    : null;
  const reason = row.closeReasonId && sight.closeReason ? reasons.get(row.closeReasonId) ?? null : null;
  const current = allStages.get(row.stageId);
  const clock = (await stageClocks(ctx, [row])).get(row.id) ?? null;
  return {
    id: row.id,
    number: row.number,
    opening: { id: opening.id, number: opening.number, title: opening.title, state: opening.state, confidential: opening.confidential },
    person: { id: row.personId, name: sight.name ? names.get(row.personId) ?? null : null, contacts },
    viewerRole: role,
    sight,
    state: row.state,
    outcome: row.outcome,
    stage: { id: row.stageId, kind: current?.kind ?? null, name: current?.name ?? null },
    stageEnteredAt: row.stageEnteredAt,
    flags: flagsOf(row, role),
    clock,
    origin: row.origin,
    source: role === 'recruiter' ? row.source : null,
    rehireAdvice: role === 'recruiter' ? await candidateRehireAdvice(ctx, row.personId) : null,
    closeReason: reason ? { code: reason.code, name: reason.name, reasonClass: reason.reasonClass } : null,
    closeNote: sight.closeNote ? row.closeNote : null,
    closedBy: row.closedBy,
    closedAt: row.closedAt,
    notInformed,
    cannotInformReason: sight.messages ? row.cannotInformReason : null,
    hiredRelationshipId: role === 'recruiter' ? row.hiredRelationshipId : null,
    transitions: transitionRows.map(item => ({
      event: item.event,
      at: item.at,
      from: item.fromKind ? { kind: item.fromKind, name: item.fromStageId ? stageNames.get(item.fromStageId)?.name ?? null : null } : null,
      to: item.toKind ? { kind: item.toKind, name: item.toStageId ? stageNames.get(item.toStageId)?.name ?? null : null } : null,
      outcome: item.outcome,
      reasonCode: item.closeReasonId && sight.closeReason ? reasons.get(item.closeReasonId)?.code ?? null : null,
      reason: role === 'recruiter' ? item.reason : null,
      means: role === 'recruiter' ? item.means : null,
      warning: item.warning,
    })),
    notes: visibleNotes.map(note => ({
      id: note.id,
      visibility: note.visibility,
      body: note.retractedAt === null ? note.body : null,
      retracted: note.retractedAt !== null,
      author: note.authorPersonId ? names.get(note.authorPersonId) ?? null : null,
      mine: note.authorPersonId !== null && note.authorPersonId === me,
      at: note.createdAt,
    })),
    messages: sight.messages ? messageViews(await messageRows(ctx, [row.id])) : null,
    submissions: submissions.map(item => ({
      number: item.number,
      at: item.at,
      cv: sight.cv && item.cvDocumentId ? { documentId: item.cvDocumentId, versionId: item.cvVersionId, fileName: currentCv?.documentId === item.cvDocumentId ? currentCv.fileName : null } : null,
    })),
    history: earlier,
    stages: stages.map(stage => ({ id: stage.id, kind: stage.kind, name: stage.name })),
    closeReasons: manage ? await reasonChoices(ctx) : [],
    actions: actionsOf(row, role, manage, notInformed),
    version: row.version,
  };
});

/** The Candidacies of a Person a recruiter reaches, newest first; empty for anyone else. */
export const personHistory = defineQuery('recruiting.personHistory', async (ctx, input: { personId: Id }): Promise<EarlierCandidacy[]> => {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(RECRUITING_VIEW);
  return historyOf(ctx, await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, input.personId)));
});

/** Whether the viewer reaches a Candidacy of the Person as a recruiter (the Person Record tab's rule). */
export async function reachesCandidacyOf(ctx: OperationContext, personId: Id): Promise<boolean> {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) return false;
  return (await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, personId))).some(item => item.role === 'recruiter');
}

export interface OwnCandidacy {
  readonly id: Id;
  readonly openingTitle: string;
  readonly status: OwnStatus;
  readonly since: Instant;
}

/** The viewer's own Candidacies with a simplified status, never a reason or a stage name (For me). */
export const myCandidacies = defineQuery('recruiting.myCandidacies', async (ctx, _input: Record<string, never>): Promise<OwnCandidacy[]> => {
  if (!ctx.can('huvela.self.use')) throw noPermission('huvela.self.use');
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const rows = await readWithAccess(ctx, {
    capability: 'huvela.self.use',
    subjectKind: candidacyKind,
    subject: { person: recruitingCandidacy.personId },
    tables: recruitingCandidacy,
    selfOnly: true,
    query: async ({ where, select }) => ctx.tx.select({
      id: recruitingCandidacy.id,
      openingId: recruitingCandidacy.openingId,
      state: recruitingCandidacy.state,
      outcome: recruitingCandidacy.outcome,
      stageId: recruitingCandidacy.stageId,
      createdAt: recruitingCandidacy.createdAt,
      ...select,
    }).from(recruitingCandidacy).where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.personId, me), where))
      .orderBy(desc(recruitingCandidacy.createdAt)),
  });
  const complete = rows.filter(row => row.openingId !== undefined && row.stageId !== undefined && row.state !== undefined && row.createdAt !== undefined);
  if (complete.length === 0) return [];
  const stages = await stagesById(ctx, complete.map(row => row.stageId!));
  const openings = await ctx.tx.select({ id: recruitingOpening.id, title: recruitingOpening.title }).from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), inArray(recruitingOpening.id, complete.map(row => row.openingId!))));
  return complete.map(row => ({
    id: row.id,
    openingTitle: openings.find(item => item.id === row.openingId)?.title ?? '',
    status: ownStatus(row.state!, row.outcome ?? null, stages.get(row.stageId!)?.kind ?? null),
    since: row.createdAt!,
  }));
});

/** The hiring manager's lens: active Candidacies of their Openings waiting at a screening or decision stage. */
export const toReview = defineQuery('recruiting.toReview', async (ctx, _input: Record<string, never>): Promise<(CandidacyCard & { readonly opening: { readonly id: Id; readonly title: string } })[]> => {
  if (!ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const waiting = ctx.tx.select({ id: recruitingOpeningStage.id }).from(recruitingOpeningStage)
    .where(and(eq(recruitingOpeningStage.organizationId, ctx.organization.id), inArray(recruitingOpeningStage.kind, [...REVIEW_KINDS])));
  const where: SQL = and(eq(recruitingCandidacy.state, 'active'), inArray(recruitingCandidacy.stageId, waiting))!;
  const reached = (await reachedCandidacies(ctx, where)).filter(item => !item.granted && item.role === 'hiring_manager');
  const { cards } = await cardsOf(ctx, reached);
  const openings = new Map<Id, string>();
  for (const id of new Set(reached.map(item => item.row.openingId))) openings.set(id, (await findOpening(ctx, id)).title);
  const openingOf = new Map(reached.map(item => [item.row.id, item.row.openingId]));
  return cards.map(card => ({ ...card, opening: { id: openingOf.get(card.id)!, title: openings.get(openingOf.get(card.id)!) ?? '' } }));
});
