/**
 * The reads of operation group `meetings`: every read takes the request
 * context and returns only what the actor's role on the series allows.
 *
 * - `mySeries`: the series the actor is in, with the counterpart, the next Meeting and open items.
 * - `series`: one series. Participants get the Meetings, action items, the handover note and, on a
 *   series that follows a change of reporting line, the predecessor's Shared Notes when the report
 *   shared them; the outgoing manager gets the dates and the handover note they may write; a
 *   manager above and HR get dates, states and cadence health only.
 * - `meeting`: one Meeting. Participants get the agenda (references resolved for the viewer), the
 *   Shared Notes, the series' open action items and the goals brief when wired; each reads only
 *   their own Author Note (`selfOnly` in the access module). Observers get the date and state.
 * - `cadenceHealth`: dates and cadence health of the series of the actor's team (`team`), or of the
 *   people a Grant of `huvela.performance.view` covers (`organization`).
 * - `icsFor`: a Meeting as an `.ics` file: the date and a link, no content.
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import { linkedPersonOf, linkedUsersOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, refuse, requirePermission } from '../templates/common';
import { type SeriesRole, reachSeries, roleOn, seriesUnder } from './access';
import { type SeriesRow, authorNoteKind, notFound } from './common';
import {
  type ActionItemState, type AgendaReferenceKind, type Cadence, type CadenceHealth, type EndReason, type MeetingState, type SeriesKind, type SeriesState,
  authorNotesReadable, cadenceHealthOf, icsText,
} from './domain/series';
import { type GoalsBrief, agendaReferenceResolver, meetingGoalsBrief } from './ports';
import { performanceActionItem, performanceAgendaItem, performanceAuthorNote, performanceHandoverNote, performanceMeeting, performanceOneOnOneSeries } from './schema';
import { meetingsToday } from './series';

type MeetingRow = typeof performanceMeeting.$inferSelect;

export interface SeriesPerson {
  readonly personId: Id;
  readonly displayName: string;
  /** Whether the Person can sign in: a Meeting written for one who cannot is "not seen by" them. */
  readonly hasAccount: boolean;
}

export interface MeetingDate {
  readonly id: Id;
  readonly version: number;
  readonly on: LocalDate;
  readonly time: LocalTime | null;
  readonly timeZone: TimeZone | null;
  readonly state: MeetingState;
  readonly recordedByManager: boolean;
}

export interface ActionItemView {
  readonly id: Id;
  readonly version: number;
  readonly text: string;
  readonly owner: { readonly personId: Id; readonly displayName: string };
  readonly dueOn: LocalDate | null;
  readonly state: ActionItemState;
  /** Carried over from the series before a change of reporting line. */
  readonly carried: boolean;
}

export interface HealthView {
  readonly health: CadenceHealth;
  readonly daysSinceHeld: number | null;
  readonly lastHeldOn: LocalDate | null;
  readonly nextOn: LocalDate | null;
}

export interface SeriesSummary {
  readonly id: Id;
  readonly version: number;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly endReason: EndReason | null;
  readonly startedOn: LocalDate;
  readonly endedOn: LocalDate | null;
  readonly role: SeriesRole;
  /** Whether the actor started the series (the manager, the mentor, the one who proposed it). */
  readonly initiator: boolean;
  readonly counterpart: SeriesPerson;
  readonly nextMeeting: MeetingDate | null;
  readonly lastHeldOn: LocalDate | null;
  /** `null` for the outgoing manager, who no longer reads the series' content. */
  readonly openActionItems: number | null;
  readonly awaitingMyAcceptance: boolean;
}

export interface SharedMeeting {
  readonly id: Id;
  readonly on: LocalDate;
  readonly state: MeetingState;
  readonly agenda: readonly string[];
  readonly sharedNotes: string | null;
}

export interface HandoverView {
  readonly body: string;
  readonly writtenAt: Instant;
  readonly author: { readonly personId: Id; readonly displayName: string };
}

export interface SeriesView {
  readonly id: Id;
  readonly version: number;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly endReason: EndReason | null;
  readonly startedOn: LocalDate;
  readonly endedOn: LocalDate | null;
  readonly role: SeriesRole;
  readonly initiator: boolean;
  readonly participants: { readonly a: SeriesPerson; readonly b: SeriesPerson };
  readonly health: HealthView;
  /** Every role reads the dates and states. */
  readonly meetings: readonly MeetingDate[];
  /** Participants only. */
  readonly actionItems: readonly ActionItemView[] | null;
  /** The handover note of this series, or of the series this one follows. */
  readonly handoverNote: HandoverView | null;
  /** The outgoing manager may still write it. */
  readonly canWriteHandover: boolean;
  /** For a series that follows a change of reporting line; `sharedHistory` only if the report shared it. */
  readonly predecessor: { readonly id: Id; readonly sharedHistory: readonly SharedMeeting[] | null } | null;
  readonly successorId: Id | null;
  /** For the report of an ended series: whom they may share it with, and whom they did. */
  readonly sharing: { readonly sharedWithId: Id | null; readonly targets: readonly { readonly seriesId: Id; readonly manager: SeriesPerson }[] } | null;
}

export interface AgendaItemView {
  readonly id: Id;
  readonly text: string;
  readonly done: boolean;
  /** Whether the viewer added it (and so may edit or remove it). */
  readonly mine: boolean;
  readonly addedBy: { readonly personId: Id; readonly displayName: string };
  /** `label` is `null` when the viewer may not read the target: the reference is shown as hidden. */
  readonly reference: { readonly kind: AgendaReferenceKind; readonly id: Id; readonly label: string | null; readonly href: string | null } | null;
}

export interface MeetingView extends MeetingDate {
  readonly seriesId: Id;
  readonly role: SeriesRole;
  readonly agenda: readonly AgendaItemView[] | null;
  readonly sharedNotes: string | null;
  /** The viewer's own Author Note; nobody else's is ever returned. */
  readonly authorNote: { readonly body: string; readonly version: number } | null;
  /** Whether the viewer may write an Author Note here. */
  readonly canWriteAuthorNote: boolean;
  readonly openActionItems: readonly ActionItemView[] | null;
  /** The counterpart's goals when the goals port is wired; `null`: the panel is not shown. */
  readonly goalsBrief: GoalsBrief | null;
}

export interface CadenceRow {
  readonly seriesId: Id;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly startedOn: LocalDate;
  readonly personA: { readonly personId: Id; readonly displayName: string };
  readonly personB: { readonly personId: Id; readonly displayName: string };
  readonly health: HealthView;
}

const s = performanceOneOnOneSeries;
const m = performanceMeeting;

async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  return people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
}

async function personRefs(ctx: OperationContext, personIds: readonly Id[]): Promise<(personId: Id) => SeriesPerson> {
  const [names, users] = await Promise.all([namesOf(ctx, personIds), linkedUsersOf(ctx, personIds)]);
  return personId => ({ personId, displayName: names.get(personId) ?? '—', hasAccount: users.has(personId) });
}

const dateOf = (row: MeetingRow): MeetingDate => ({
  id: row.id,
  version: row.version,
  on: row.scheduledOn,
  time: row.scheduledAt ?? null,
  timeZone: row.timeZone ?? null,
  state: row.state,
  recordedByManager: row.recordedByManager,
});

async function meetingsOf(ctx: OperationContext, seriesIds: readonly Id[]): Promise<MeetingRow[]> {
  if (seriesIds.length === 0) return [];
  return ctx.tx.select().from(m)
    .where(and(eq(m.organizationId, ctx.organization.id), inArray(m.seriesId, [...seriesIds])))
    .orderBy(asc(m.scheduledOn), asc(m.createdAt));
}

/** Health of a series from its Meetings, as of today (an ended series as of its last day). */
function healthOf(row: SeriesRow, meetings: readonly MeetingRow[], today: LocalDate): HealthView {
  const own = meetings.filter(meeting => meeting.seriesId === row.id);
  const held = own.filter(meeting => meeting.state === 'held').map(meeting => meeting.scheduledOn);
  const lastHeldOn = held.length > 0 ? held[held.length - 1]! : null;
  const next = own.find(meeting => meeting.state === 'planned' && meeting.scheduledOn >= today) ?? null;
  const asOf = row.endedOn !== null && row.endedOn < today ? row.endedOn : today;
  const health = cadenceHealthOf({ state: row.state, since: row.startedOn, lastHeldOn, today: asOf });
  return { ...health, lastHeldOn, nextOn: next?.scheduledOn ?? null };
}

async function actionItemsOf(ctx: OperationContext, seriesId: Id, options: { openOnly?: boolean } = {}): Promise<ActionItemView[]> {
  const x = performanceActionItem;
  const rows = await ctx.tx.select().from(x)
    .where(and(eq(x.organizationId, ctx.organization.id), eq(x.seriesId, seriesId), ...(options.openOnly ? [eq(x.state, 'open')] : [])))
    .orderBy(asc(x.createdAt));
  const names = await namesOf(ctx, rows.map(row => row.ownerPersonId));
  return rows.map(row => ({
    id: row.id,
    version: row.version,
    text: row.text,
    owner: { personId: row.ownerPersonId, displayName: names.get(row.ownerPersonId) ?? '—' },
    dueOn: row.dueOn ?? null,
    state: row.state,
    carried: row.carriedFromId !== null,
  }));
}

/** The series the actor is in, newest first: live ones, then ended ones they still reach. */
export const mySeries = defineQuery('performance.mySeries', async (ctx, _input: Record<string, never>): Promise<SeriesSummary[]> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const actorPersonId = await linkedPersonOf(ctx);
  if (actorPersonId === null) return [];
  const rows = (await seriesUnder(ctx, PERFORMANCE_PARTICIPATE, or(eq(s.personAId, actorPersonId), eq(s.personBId, actorPersonId))))
    .filter(row => roleOn(row, actorPersonId).role !== 'observer');
  const today = meetingsToday(ctx);
  const meetings = await meetingsOf(ctx, rows.map(row => row.id));
  const x = performanceActionItem;
  const open = rows.length === 0
    ? []
    : await ctx.tx.select({ seriesId: x.seriesId }).from(x)
        .where(and(eq(x.organizationId, ctx.organization.id), inArray(x.seriesId, rows.map(row => row.id)), eq(x.state, 'open')));
  const refOf = await personRefs(ctx, rows.map(row => (row.personAId === actorPersonId ? row.personBId : row.personAId)));
  const order = { active: 0, proposed: 1, ended: 2 } as const;
  return rows
    .map((row) => {
      const { role } = roleOn(row, actorPersonId);
      const health = healthOf(row, meetings, today);
      const next = meetings.find(meeting => meeting.seriesId === row.id && meeting.state === 'planned' && meeting.scheduledOn >= today);
      return {
        id: row.id,
        version: row.version,
        kind: row.kind,
        cadence: row.cadence,
        state: row.state,
        endReason: row.endReason ?? null,
        startedOn: row.startedOn,
        endedOn: row.endedOn ?? null,
        role,
        initiator: row.personAId === actorPersonId,
        counterpart: refOf(row.personAId === actorPersonId ? row.personBId : row.personAId),
        nextMeeting: role === 'participant' && next ? dateOf(next) : null,
        lastHeldOn: health.lastHeldOn,
        openActionItems: role === 'participant' ? open.filter(item => item.seriesId === row.id).length : null,
        awaitingMyAcceptance: row.state === 'proposed' && row.personBId === actorPersonId,
      };
    })
    .sort((left, right) => order[left.state] - order[right.state] || right.startedOn.localeCompare(left.startedOn));
});

async function handoverOf(ctx: OperationContext, seriesId: Id): Promise<HandoverView | null> {
  const h = performanceHandoverNote;
  const [row] = await ctx.tx.select().from(h).where(and(eq(h.organizationId, ctx.organization.id), eq(h.seriesId, seriesId)));
  if (!row) return null;
  const names = await namesOf(ctx, [row.authorPersonId]);
  return { body: row.body, writtenAt: row.writtenAt, author: { personId: row.authorPersonId, displayName: names.get(row.authorPersonId) ?? '—' } };
}

async function agendaTextsOf(ctx: OperationContext, meetingIds: readonly Id[]): Promise<ReadonlyMap<Id, string[]>> {
  const a = performanceAgendaItem;
  if (meetingIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ meetingId: a.meetingId, text: a.text }).from(a)
    .where(and(eq(a.organizationId, ctx.organization.id), inArray(a.meetingId, [...meetingIds])))
    .orderBy(asc(a.position), asc(a.createdAt));
  const byMeeting = new Map<Id, string[]>();
  for (const row of rows) byMeeting.set(row.meetingId, [...(byMeeting.get(row.meetingId) ?? []), row.text]);
  return byMeeting;
}

/** One series as the actor's role sees it; `not_found` for a series no rule reaches. */
export const series = defineQuery('performance.series', async (ctx, input: { seriesId: Id }): Promise<SeriesView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, role, actorPersonId } = await reachSeries(ctx, input.seriesId);
  const today = meetingsToday(ctx);
  const meetings = await meetingsOf(ctx, [row.id]);
  const refOf = await personRefs(ctx, [row.personAId, row.personBId]);
  const participant = role === 'participant';
  const isReport = participant && actorPersonId === row.personBId;

  let handoverNote: HandoverView | null = null;
  if (role !== 'observer') handoverNote = await handoverOf(ctx, row.id);
  let predecessor: SeriesView['predecessor'] = null;
  if (row.predecessorId) {
    const [previous] = await ctx.tx.select().from(s).where(and(eq(s.organizationId, ctx.organization.id), eq(s.id, row.predecessorId)));
    if (previous && participant) {
      handoverNote = handoverNote ?? await handoverOf(ctx, previous.id);
      let sharedHistory: SharedMeeting[] | null = null;
      if (previous.sharedWithId === row.id) {
        const earlier = await meetingsOf(ctx, [previous.id]);
        const agenda = await agendaTextsOf(ctx, earlier.map(meeting => meeting.id));
        sharedHistory = earlier
          .filter(meeting => meeting.state === 'held')
          .map(meeting => ({ id: meeting.id, on: meeting.scheduledOn, state: meeting.state, agenda: agenda.get(meeting.id) ?? [], sharedNotes: meeting.sharedNotes ?? null }));
      }
      predecessor = { id: previous.id, sharedHistory };
    }
  }

  let sharing: SeriesView['sharing'] = null;
  if (isReport && row.state === 'ended' && row.endReason === 'reporting_line_changed') {
    const live = await ctx.tx.select().from(s)
      .where(and(eq(s.organizationId, ctx.organization.id), eq(s.personBId, row.personBId), eq(s.kind, 'manager_report'), eq(s.state, 'active')));
    const targets = live.filter(target => target.personAId !== row.personAId);
    const targetRef = await personRefs(ctx, targets.map(target => target.personAId));
    sharing = { sharedWithId: row.sharedWithId ?? null, targets: targets.map(target => ({ seriesId: target.id, manager: targetRef(target.personAId) })) };
  }

  return {
    id: row.id,
    version: row.version,
    kind: row.kind,
    cadence: row.cadence,
    state: row.state,
    endReason: row.endReason ?? null,
    startedOn: row.startedOn,
    endedOn: row.endedOn ?? null,
    role,
    initiator: actorPersonId !== null && row.personAId === actorPersonId,
    participants: { a: refOf(row.personAId), b: refOf(row.personBId) },
    health: healthOf(row, meetings, today),
    meetings: meetings.map(dateOf),
    actionItems: participant ? await actionItemsOf(ctx, row.id) : null,
    handoverNote,
    canWriteHandover: role === 'former_participant' && authorNotesReadable(row.endedOn ?? null, today) && (await handoverOf(ctx, row.id)) === null,
    predecessor,
    successorId: isReport ? row.successorId ?? null : null,
    sharing,
  };
});

/** The viewer's own Author Note on a Meeting, read by the access module as a self-only record. */
async function ownAuthorNote(ctx: OperationContext, meetingId: Id): Promise<{ body: string; version: number } | null> {
  const n = performanceAuthorNote;
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: authorNoteKind,
    subject: { person: n.authorPersonId },
    tables: [n],
    selfOnly: true,
    query: async ({ where, select }) => ctx.tx.select({ id: n.id, body: n.body, version: n.version, ...select }).from(n)
      .where(and(eq(n.organizationId, ctx.organization.id), eq(n.meetingId, meetingId), where)),
  });
  const [row] = rows;
  return row && typeof row.body === 'string' && row.version !== undefined ? { body: row.body, version: row.version } : null;
}

async function resolvedAgenda(ctx: OperationContext, meetingId: Id, actorPersonId: Id | null): Promise<AgendaItemView[]> {
  const a = performanceAgendaItem;
  const rows = await ctx.tx.select().from(a)
    .where(and(eq(a.organizationId, ctx.organization.id), eq(a.meetingId, meetingId)))
    .orderBy(asc(a.position), asc(a.createdAt));
  const resolved = new Map<string, { label: string; href: string | null }>();
  const kinds = [...new Set(rows.flatMap(row => (row.referenceKind ? [row.referenceKind] : [])))];
  for (const kind of kinds) {
    const resolve = agendaReferenceResolver(kind);
    if (!resolve) continue;
    const ids = rows.flatMap(row => (row.referenceKind === kind && row.referenceId ? [row.referenceId] : []));
    const found = await resolve(ctx, ids);
    for (const [id, reference] of found) resolved.set(`${kind}:${id}`, reference);
  }
  const names = await namesOf(ctx, rows.map(row => row.addedByPersonId));
  return rows.map((row) => {
    const reference = row.referenceKind && row.referenceId ? resolved.get(`${row.referenceKind}:${row.referenceId}`) ?? null : null;
    return {
      id: row.id,
      text: row.text,
      done: row.done,
      mine: actorPersonId !== null && row.addedByPersonId === actorPersonId,
      addedBy: { personId: row.addedByPersonId, displayName: names.get(row.addedByPersonId) ?? '—' },
      reference: row.referenceKind && row.referenceId ? { kind: row.referenceKind, id: row.referenceId, label: reference?.label ?? null, href: reference?.href ?? null } : null,
    };
  });
}

async function meetingRow(ctx: OperationContext, meetingId: Id): Promise<MeetingRow> {
  const [row] = await ctx.tx.select().from(m).where(and(eq(m.organizationId, ctx.organization.id), eq(m.id, meetingId)));
  if (!row) throw notFound('performance_meeting');
  return row;
}

/** One Meeting as the actor's role on its series sees it. */
export const meeting = defineQuery('performance.meeting', async (ctx, input: { meetingId: Id }): Promise<MeetingView> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const row = await meetingRow(ctx, input.meetingId);
  const reached = await reachSeries(ctx, row.seriesId);
  const today = meetingsToday(ctx);
  const participant = reached.role === 'participant';
  const notesReadable = participant || (reached.role === 'former_participant' && authorNotesReadable(reached.row.endedOn ?? null, today));
  const brief = participant ? meetingGoalsBrief() : null;
  return {
    ...dateOf(row),
    seriesId: row.seriesId,
    role: reached.role,
    agenda: participant ? await resolvedAgenda(ctx, row.id, reached.actorPersonId) : null,
    sharedNotes: participant ? row.sharedNotes ?? null : null,
    authorNote: notesReadable ? await ownAuthorNote(ctx, row.id) : null,
    canWriteAuthorNote: participant && reached.row.state !== 'proposed',
    openActionItems: participant ? await actionItemsOf(ctx, row.seriesId, { openOnly: true }) : null,
    goalsBrief: brief ? await brief.briefFor(ctx, { personId: reached.row.personBId, on: today }) : null,
  };
});

/**
 * Dates and cadence health of live series ("no 1:1 held in 60 days"), never content: of the actor's
 * team (series about the people below them, and the manager series they hold), or of the people
 * HR's Grant covers.
 */
export const cadenceHealth = defineQuery('performance.cadenceHealth', async (ctx, input: { scope: 'team' | 'organization' }): Promise<CadenceRow[]> => {
  const live = inArray(s.state, ['proposed', 'active']);
  let rows: SeriesRow[];
  if (input.scope === 'organization') {
    requirePermission(ctx, PERFORMANCE_VIEW);
    rows = await seriesUnder(ctx, PERFORMANCE_VIEW, live);
  }
  else {
    requirePermission(ctx, PERFORMANCE_PARTICIPATE);
    const actorPersonId = await linkedPersonOf(ctx);
    if (actorPersonId === null) return [];
    rows = (await seriesUnder(ctx, PERFORMANCE_PARTICIPATE, live))
      .filter(row => row.personBId !== actorPersonId && (row.personAId !== actorPersonId || row.kind === 'manager_report' || row.kind === 'skip_level'));
  }
  const today = meetingsToday(ctx);
  const meetings = await meetingsOf(ctx, rows.map(row => row.id));
  const names = await namesOf(ctx, rows.flatMap(row => [row.personAId, row.personBId]));
  const ref = (personId: Id) => ({ personId, displayName: names.get(personId) ?? '—' });
  return rows
    .map(row => ({
      seriesId: row.id,
      kind: row.kind,
      cadence: row.cadence,
      state: row.state,
      startedOn: row.startedOn,
      personA: ref(row.personAId),
      personB: ref(row.personBId),
      health: healthOf(row, meetings, today),
    }))
    .sort((left, right) => left.personB.displayName.localeCompare(right.personB.displayName));
});

/** A Meeting as an `.ics` file for a participant: the date, the time in its zone and a link, no content. */
export const icsFor = defineQuery('performance.icsFor', async (ctx, input: { meetingId: Id }): Promise<{ readonly fileName: string; readonly content: string }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const row = await meetingRow(ctx, input.meetingId);
  const reached = await reachSeries(ctx, row.seriesId);
  if (reached.role !== 'participant') throw refuse('no_access', 'meetings.participants_only');
  const stamp = ctx.clock.now().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const content = icsText({
    uid: `${row.id}@huvela`,
    date: row.scheduledOn,
    time: row.scheduledAt ?? null,
    zone: row.timeZone ?? null,
    summary: '1:1',
    url: `/huvela/me/growth/one-on-ones/${row.seriesId}`,
    cancelled: row.state === 'cancelled',
    stamp,
  });
  return { fileName: `one-on-one-${row.scheduledOn}.ics`, content };
});
