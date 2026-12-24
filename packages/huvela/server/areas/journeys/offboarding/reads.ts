/**
 * What offboarding shows.
 *
 * - `offboardingCases(ctx, { state?, legalEntityId? })`: HR's list (`huvela.offboarding.view`,
 *   through the access module), the soonest last day first. An undisclosed case is listed only for
 *   the members of its Need-to-know List; a manager's request not yet opened shows to HR holders of
 *   `huvela.offboarding.undisclosed` as a neutral row, without the person, until one opens it.
 * - `offboardingCase(ctx, { caseId })`: one case for HR: the Notice Record revisions, the Dismissal
 *   Assessment, the Communication, the Need-to-know List, the Holdings from every registered
 *   source, the Work Hand-over, the Exit Conversation (its notes only with
 *   `huvela.exit_interviews.read`), the Rehire Note (only with `huvela.rehire_notes.read`) and what the
 *   reader may do.
 * - `noticeFacts(ctx, { relationshipId })`: what payroll reads of the Notice Record, once the case
 *   is disclosed; `null` before, so payroll never learns of an undisclosed case.
 */
import { type SQL, and, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type EndingState, type ProtectionOutcome, type TerminationInitiator, type TerminationModality, endingStates } from '../../people';
import { journeysToday } from '../engine/kinds';
import { type Holding, registeredHoldingsSources } from '../engine/ports';
import { exitOf, handoverOf, openStatutoryItems, reachesRehire, readsExit, rehireNotesOf } from './after';
import { type AssessmentView, assessmentView, latestAssessment } from './assessment';
import { type CaseRow, hrSees, isMember, membersOf, viewerOf } from './cases';
import {
  type Acknowledgement, type CaseState, type CommunicationMode, type ExitState, type HandoverState, type NoticeSource, type NotifyingParty, type ReducedHoursOption, type Regime,
  type RehireCategory, type RehireState, appliedAtCommunication, isOpen,
} from './domain/model';
import type { PlanDeadline, PlanWarning } from './domain/plan';
import {
  OFFBOARDING_MANAGE, OFFBOARDING_UNDISCLOSED, OFFBOARDING_VIEW, REHIRE_NOTES_MANAGE, REHIRE_NOTES_READ, noPermission, notFound, offboardingCaseKind,
} from './kinds';
import { type NoticeRow, noticesOf } from './notice';
import { decidedState } from './planning';
import type { NoticeFacts } from './ports';
import { journeysCommunication, journeysNotice, journeysOffboardingCase } from './schema';

export interface CaseSummary {
  readonly id: Id;
  /** `false` for a request HR has not opened, shown without the person. */
  readonly named: boolean;
  readonly personId: Id | null;
  readonly personName: string | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
  readonly modality: TerminationModality | null;
  readonly initiator: TerminationInitiator | null;
  readonly state: CaseState;
  readonly disclosed: boolean;
  readonly lastDayWorked: LocalDate | null;
  readonly terminationDate: LocalDate | null;
  readonly requestedAt: string | null;
  readonly communicatedAt: string | null;
  readonly version: number;
}

export interface NoticeView {
  readonly revision: number;
  readonly notifyingParty: NotifyingParty;
  readonly givenAt: string;
  readonly givenOn: LocalDate;
  readonly communicated: boolean;
  readonly regime: Regime;
  readonly baseDays: number;
  readonly proportionalDays: number;
  readonly source: NoticeSource;
  readonly reducedHoursOption: ReducedHoursOption | null;
  readonly lastDayWorked: LocalDate;
  readonly terminationDate: LocalDate;
  readonly projectedEnd: LocalDate | null;
  readonly deadlines: readonly PlanDeadline[];
  readonly warnings: readonly PlanWarning[];
  readonly pack: string;
  readonly createdAt: string;
}

export interface CommunicationView {
  readonly communicatedAt: string;
  readonly mode: CommunicationMode;
  readonly byName: string | null;
  readonly witnesses: readonly string[];
  readonly noticeDocumentVersionId: Id | null;
  readonly acknowledgement: Acknowledgement;
}

export interface MemberView {
  readonly personId: Id | null;
  readonly name: string | null;
  readonly addedAt: string;
}

export interface HandoverItemView {
  readonly id: Id;
  readonly topic: string;
  readonly description: string | null;
  readonly successorPersonId: Id | null;
  readonly successorName: string | null;
  readonly state: HandoverState;
  readonly dueOn: LocalDate | null;
  readonly version: number;
}

export interface ExitView {
  readonly id: Id;
  readonly state: ExitState;
  readonly interviewerName: string | null;
  readonly scheduledOn: LocalDate | null;
  readonly heldOn: LocalDate | null;
  /** `null` and `hidden` for a reader without `huvela.exit_interviews.read`. */
  readonly notes: string | null;
  readonly departureFactors: readonly string[];
  readonly hidden: boolean;
  readonly version: number;
}

export interface RehireView {
  readonly id: Id;
  readonly category: RehireCategory;
  readonly note: string;
  readonly state: RehireState;
  readonly expiresOn: LocalDate;
  readonly setByMe: boolean;
  readonly version: number;
}

export interface HoldingView extends Holding {
  readonly source: string;
}

export interface OffboardingCaseView extends CaseSummary {
  readonly kind: CaseRow['kind'];
  readonly reasonCode: string;
  readonly regime: Regime;
  readonly announceFrom: LocalDate | null;
  readonly proposedLastDay: LocalDate | null;
  readonly justification: string | null;
  readonly movementId: Id | null;
  readonly movementState: EndingState['state'] | null;
  readonly journeyId: Id | null;
  /** Whether the Communication applies the termination (an employer's dismissal, ADR 0082). */
  readonly appliedAtCommunication: boolean;
  readonly notices: readonly NoticeView[];
  readonly assessment: AssessmentView | null;
  readonly protection: ProtectionOutcome;
  readonly communication: CommunicationView | null;
  /** The Need-to-know List; empty once the case is disclosed. */
  readonly members: readonly MemberView[];
  readonly holdings: readonly HoldingView[];
  /** The Holdings sources that could not answer: shown as unknown, never as nothing held. */
  readonly holdingsUnanswered: readonly string[];
  readonly handover: readonly HandoverItemView[];
  readonly exitConversation: ExitView | null;
  /** `null` for a reader without `huvela.rehire_notes.read`. */
  readonly rehireNote: RehireView | null;
  readonly openStatutoryItems: number;
  readonly may: {
    readonly manage: boolean;
    readonly plan: boolean;
    readonly submit: boolean;
    readonly communicate: boolean;
    readonly close: boolean;
    readonly withdraw: boolean;
    readonly offerExit: boolean;
    readonly recordExit: boolean;
    readonly setRehireNote: boolean;
  };
}

export interface OffboardingCaseFilters {
  readonly state?: CaseState | null;
  readonly legalEntityId?: Id | null;
}

const anchors = {
  person: journeysOffboardingCase.personId, relationship: journeysOffboardingCase.relationshipId, legalEntity: journeysOffboardingCase.legalEntityId,
};

async function namesOf(ctx: OperationContext, ids: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const unique = [...new Set(ids.filter((id): id is Id => id !== null))];
  return unique.length === 0 ? new Map() : people(ctx).displayNames(ctx, { personIds: unique, purpose: 'everyday' });
}

async function latestNotices(ctx: OperationContext, caseIds: readonly Id[]): Promise<ReadonlyMap<Id, NoticeRow>> {
  if (caseIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(journeysNotice)
    .where(and(eq(journeysNotice.organizationId, ctx.organization.id), inArray(journeysNotice.caseId, [...caseIds])))
    .orderBy(desc(journeysNotice.revision));
  const out = new Map<Id, NoticeRow>();
  for (const row of rows) if (!out.has(row.caseId)) out.set(row.caseId, row);
  return out;
}

function summaryOf(row: CaseRow, input: { named: boolean; name: string | null; notice: NoticeRow | undefined; movement: EndingState | null }): CaseSummary {
  const named = input.named;
  return {
    id: row.id,
    named,
    personId: named ? row.personId : null,
    personName: named ? input.name : null,
    relationshipId: named ? row.relationshipId : null,
    legalEntityId: named ? row.legalEntityId : null,
    modality: named ? row.modality : null,
    initiator: named ? row.initiator : null,
    state: decidedState(row.state, input.movement),
    disclosed: row.disclosed,
    lastDayWorked: named ? input.notice?.lastDayWorked ?? row.proposedLastDay : null,
    terminationDate: named ? input.notice?.terminationDate ?? null : null,
    requestedAt: row.requestedAt,
    communicatedAt: row.communicatedAt,
    version: row.version,
  };
}

/** How the viewer stands towards a case: named (they see it), neutral (a request they may open) or nothing. */
async function standingOf(ctx: OperationContext, row: CaseRow, member: boolean): Promise<'named' | 'neutral' | null> {
  if (row.disclosed) return 'named';
  const undisclosed = ctx.can(OFFBOARDING_UNDISCLOSED) && await hrSeesUndisclosed(ctx, row);
  if (undisclosed && member) return 'named';
  if (undisclosed && row.state === 'requested' && ctx.can(OFFBOARDING_MANAGE)) return 'neutral';
  return null;
}

async function hrSeesUndisclosed(ctx: OperationContext, row: CaseRow): Promise<boolean> {
  return hrSees(ctx, { ...row, disclosed: true }, OFFBOARDING_UNDISCLOSED);
}

const byLastDay = (a: CaseSummary, b: CaseSummary) => {
  if (a.lastDayWorked === null || b.lastDayWorked === null) return a.lastDayWorked === b.lastDayWorked ? 0 : a.lastDayWorked === null ? 1 : -1;
  return LocalDate.compare(a.lastDayWorked, b.lastDayWorked);
};

export const offboardingCases = defineQuery('journeys.offboardingCases', async (ctx, input: OffboardingCaseFilters): Promise<CaseSummary[]> => {
  if (!ctx.can(OFFBOARDING_VIEW)) throw noPermission(OFFBOARDING_VIEW);
  const where: SQL[] = [];
  if (input.legalEntityId) where.push(eq(journeysOffboardingCase.legalEntityId, input.legalEntityId));
  const rows = await readWithAccess(ctx, {
    capability: OFFBOARDING_VIEW,
    subjectKind: offboardingCaseKind,
    subject: anchors,
    tables: journeysOffboardingCase,
    query: ({ where: reach, select }) => ctx.tx.select({ ...getTableColumns(journeysOffboardingCase), ...select }).from(journeysOffboardingCase)
      .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), reach, ...where))
      .orderBy(journeysOffboardingCase.createdAt)
      .limit(300),
  });
  const visible = rows.filter(row => row.accessHidden.length === 0) as unknown as CaseRow[];
  const members = await membersOf(ctx, visible.filter(row => !row.disclosed).map(row => row.id));
  const viewer = await viewerOf(ctx);
  const standings: { row: CaseRow; standing: 'named' | 'neutral' }[] = [];
  for (const row of visible) {
    const standing = await standingOf(ctx, row, isMember(members.filter(item => item.caseId === row.id), viewer));
    if (standing) standings.push({ row, standing });
  }
  const named = standings.filter(item => item.standing === 'named').map(item => item.row);
  const names = await namesOf(ctx, named.map(row => row.personId));
  const notices = await latestNotices(ctx, named.map(row => row.id));
  const movements = await endingStates(ctx, { movementIds: standings.flatMap(item => (item.row.movementId ? [item.row.movementId] : [])) });
  return standings
    .map(({ row, standing }) => summaryOf(row, {
      named: standing === 'named', name: names.get(row.personId) ?? null, notice: notices.get(row.id), movement: row.movementId ? movements.get(row.movementId) ?? null : null,
    }))
    .filter(item => !input.state || item.state === input.state)
    .sort(byLastDay);
});

const noticeView = (row: NoticeRow): NoticeView => ({
  revision: row.revision,
  notifyingParty: row.notifyingParty,
  givenAt: row.givenAt,
  givenOn: row.givenOn,
  communicated: row.communicated,
  regime: row.regime,
  baseDays: row.baseDays,
  proportionalDays: row.proportionalDays,
  source: row.source,
  reducedHoursOption: row.reducedHoursOption,
  lastDayWorked: row.lastDayWorked,
  terminationDate: row.terminationDate,
  projectedEnd: row.projectedEnd,
  deadlines: row.deadlines,
  warnings: row.warnings,
  pack: row.pack,
  createdAt: row.createdAt,
});

/** What every Holdings source lists for the relationship on the last day. */
async function holdingsOf(ctx: OperationContext, row: CaseRow, date: LocalDate): Promise<{ holdings: HoldingView[]; unanswered: string[] }> {
  const holdings: HoldingView[] = [];
  const unanswered: string[] = [];
  for (const source of registeredHoldingsSources()) {
    try {
      const listed = await source.find(ctx, { relationshipId: row.relationshipId, date });
      holdings.push(...listed.map(holding => ({ ...holding, source: source.kind })));
    }
    catch {
      unanswered.push(source.kind);
    }
  }
  return { holdings, unanswered };
}

export const offboardingCase = defineQuery('journeys.offboardingCase', async (ctx, input: { caseId: Id }): Promise<OffboardingCaseView> => {
  if (!ctx.can(OFFBOARDING_VIEW)) throw noPermission(OFFBOARDING_VIEW);
  const [row] = await ctx.tx.select().from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, input.caseId)));
  if (!row) throw notFound('journeys_offboarding_case');
  const members = await membersOf(ctx, [row.id]);
  if (!(await hrSees(ctx, row, OFFBOARDING_VIEW, members))) throw notFound('journeys_offboarding_case');
  // The reads the access module logs: one per record shown.
  await readWithAccess(ctx, {
    capability: OFFBOARDING_VIEW,
    subjectKind: offboardingCaseKind,
    subject: anchors,
    tables: journeysOffboardingCase,
    query: ({ where: reach, select }) => ctx.tx.select({ id: journeysOffboardingCase.id, ...select }).from(journeysOffboardingCase)
      .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, row.id), reach)),
  });
  const movement = row.movementId ? (await endingStates(ctx, { movementIds: [row.movementId] })).get(row.movementId) ?? null : null;
  const notices = await noticesOf(ctx, row.id);
  const latest = notices.at(-1);
  const assessment = await latestAssessment(ctx, row.id);
  const [communication] = await ctx.tx.select().from(journeysCommunication)
    .where(and(eq(journeysCommunication.organizationId, ctx.organization.id), eq(journeysCommunication.caseId, row.id)));
  const handover = await handoverOf(ctx, row.id);
  const exit = await exitOf(ctx, row.id);
  const exitReader = exit ? await readsExit(ctx, row) : false;
  const rehireReader = await reachesRehire(ctx, row, REHIRE_NOTES_READ);
  const rehire = rehireReader ? (await rehireNotesOf(ctx, [row.id])).at(-1) ?? null : null;
  const names = await namesOf(ctx, [
    row.personId, communication?.byPersonId ?? null, exit?.interviewerPersonId ?? null, ...members.map(item => item.memberPersonId), ...handover.map(item => item.successorPersonId),
  ]);
  const manage = ctx.can(OFFBOARDING_MANAGE) && await hrSees(ctx, row, OFFBOARDING_MANAGE, members);
  const state = decidedState(row.state, movement);
  const { holdings, unanswered } = await holdingsOf(ctx, row, latest?.lastDayWorked ?? journeysToday(ctx));
  const openItems = await openStatutoryItems(ctx, row);
  const viewer = await viewerOf(ctx);
  const assessed = assessment ? assessmentView(row, assessment) : null;
  return {
    ...summaryOf(row, { named: true, name: names.get(row.personId) ?? null, notice: latest, movement }),
    kind: row.kind,
    reasonCode: row.reasonCode,
    regime: row.regime,
    announceFrom: row.announceFrom,
    proposedLastDay: row.proposedLastDay,
    justification: row.justification,
    movementId: row.movementId,
    movementState: movement?.state ?? null,
    journeyId: row.journeyId,
    appliedAtCommunication: appliedAtCommunication(row.modality),
    notices: notices.map(noticeView),
    assessment: assessed,
    protection: assessed && assessed.noticeRevision === row.noticeRevision ? assessed.outcome : 'unknown',
    communication: communication
      ? {
          communicatedAt: communication.communicatedAt,
          mode: communication.mode,
          byName: communication.byPersonId ? names.get(communication.byPersonId) ?? null : null,
          witnesses: communication.witnesses,
          noticeDocumentVersionId: communication.noticeDocumentVersionId,
          acknowledgement: communication.acknowledgement,
        }
      : null,
    members: row.disclosed ? [] : members.map(item => ({ personId: item.memberPersonId, name: item.memberPersonId ? names.get(item.memberPersonId) ?? null : null, addedAt: item.addedAt })),
    holdings,
    holdingsUnanswered: unanswered,
    handover: handover.map(item => ({
      id: item.id,
      topic: item.topic,
      description: item.description,
      successorPersonId: item.successorPersonId,
      successorName: item.successorPersonId ? names.get(item.successorPersonId) ?? null : null,
      state: item.state,
      dueOn: item.dueOn,
      version: item.version,
    })),
    exitConversation: exit
      ? {
          id: exit.id,
          state: exit.state,
          interviewerName: exit.interviewerPersonId ? names.get(exit.interviewerPersonId) ?? null : null,
          scheduledOn: exit.scheduledOn,
          heldOn: exit.heldOn,
          notes: exitReader ? exit.notes : null,
          departureFactors: exitReader ? exit.departureFactors : [],
          hidden: !exitReader,
          version: exit.version,
        }
      : null,
    rehireNote: rehire
      ? { id: rehire.id, category: rehire.category, note: rehire.note, state: rehire.state, expiresOn: rehire.expiresOn, setByMe: rehire.setBy === viewer.userId, version: rehire.version }
      : null,
    openStatutoryItems: openItems,
    may: {
      manage,
      plan: manage && (state === 'planning' || state === 'deciding' || state === 'decided'),
      submit: manage && state === 'planning' && row.noticeRevision > 0,
      communicate: manage && state === 'decided',
      close: manage && state === 'communicated' && openItems === 0,
      withdraw: manage && isOpen(state),
      offerExit: manage && (state === 'communicated' || state === 'closed') && exit === null && row.modality !== 'death' && row.modality !== 'dismissal_for_cause',
      recordExit: manage && exitReader && exit?.state === 'scheduled',
      setRehireNote: (state === 'communicated' || state === 'closed') && await reachesRehire(ctx, row, REHIRE_NOTES_MANAGE),
    },
  };
});

/**
 * What payroll reads of the Notice Record (ADR 0082): the latest revision of the relationship's
 * latest case that is disclosed and not withdrawn or rejected; `null` otherwise. Not an
 * access-checked read: payroll decides access for its own records.
 */
export const noticeFacts = defineQuery('journeys.noticeFacts', async (ctx, input: { relationshipId: Id }): Promise<NoticeFacts | null> => {
  const cases = await ctx.tx.select().from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.relationshipId, input.relationshipId)))
    .orderBy(desc(journeysOffboardingCase.createdAt));
  const row = cases.find(item => item.disclosed && item.state !== 'withdrawn' && item.state !== 'rejected' && item.noticeRevision > 0);
  if (!row) return null;
  const [notice] = await ctx.tx.select().from(journeysNotice)
    .where(and(eq(journeysNotice.organizationId, ctx.organization.id), eq(journeysNotice.caseId, row.id), eq(journeysNotice.revision, row.noticeRevision)));
  if (!notice) return null;
  return {
    caseId: row.id,
    relationshipId: row.relationshipId,
    modality: row.modality,
    revision: notice.revision,
    notifyingParty: notice.notifyingParty,
    givenAt: notice.givenAt,
    communicated: notice.communicated,
    regime: notice.regime,
    baseDays: notice.baseDays,
    proportionalDays: notice.proportionalDays,
    source: notice.source,
    reducedHoursOption: notice.reducedHoursOption,
    lastDayWorked: notice.lastDayWorked,
    terminationDate: notice.terminationDate,
    projectedEnd: notice.projectedEnd,
    pack: notice.pack,
    packRelease: notice.packRelease,
  };
});
