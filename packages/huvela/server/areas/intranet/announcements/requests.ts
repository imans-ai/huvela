/**
 * Read Confirmation Requests (ADR 0142 as amended): who is asked, by when, and what happens as
 * people come and go. Called by the Publications group when a version reaches readers or is
 * withdrawn, by this group's commands and reads, by the due work and by the people events.
 *
 * - `confirmationBlock`: a confirmation-required announcement addressed to fewer than three people,
 *   or on a Representatives' Board, may not publish.
 * - `onRelease`: when a version reaches readers. The first version and every material one become
 *   the version readers are asked about (and opens count for); a minor one keeps it. For a
 *   confirmation-required announcement a material version stores one request per addressed
 *   Person, with the due date counted in that person's business days, the stamp
 *   `open_state_shared` from the switch, the two reminders, the readership checkpoints and the
 *   purge of opens; earlier pending requests are superseded and confirmed ones stay with their own
 *   version. One notice goes out (in place of the important one when it is both).
 * - `reconcilePerson`: a person who entered the Audience is asked while `enrol_until` has not
 *   passed; a person who left it (a transfer, the end of the last relationship) has a pending
 *   request closed as `not_applicable`; a confirmed one stays.
 * - `onWithdrawn`: pending requests close as `not_applicable`.
 * - The facts of the Follow-up List: who opened the version, who was told in person, who has a
 *   sign-in, who is away or back for less than two business days.
 */
import { and, eq, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import { absenceOverlays, personKind as PERSON_KIND } from '../../people';
import { linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { addBusinessDays, calendarOfRelationship } from '../../../kernel/calendar';
import { kioskReachable } from '../../../kernel/devices';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { relationshipFacts } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { cancel, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { findSpace } from '../spaces/spaces';
import { type VersionRow, findVersion, variantsOf } from '../publications/content';
import { spaceOpen } from '../publications/domain/visibility';
import { type IssuerRow, findIssuer } from '../publications/issuers';
import { intranetToday, publicationKind } from '../publications/kinds';
import { reachOf } from '../publications/reach';
import { intranetPublication } from '../publications/schema';
import { type PublicationRow, type SpaceRow, type Subject, matches, spaceFacts, subjectOf } from '../publications/visibility';
import {
  type ConfirmationRefusal, PAUSE_AFTER_RETURN, type Reach, type RequestReason, addWeekdays, confirmationRefusal, followUpPaused, reminderDays,
} from './domain/followup';
import { CHECKPOINTS, type Checkpoint } from './domain/readership';
import { readConfirmationRequestKind } from './kinds';
import { type AnnouncementAsks, type AnnouncementAsksRow, asksOf, asksRow, detailCache } from './settings';
import {
  intranetAnnouncement, intranetAnnouncementOpen, intranetAttestation, intranetReadConfirmationRequest,
} from './schema';
import {
  confirmationReminderType, confirmationReminderWork, confirmationRequestedQuietType, confirmationRequestedType, openPurgeWork, readershipCheckpointWork,
  reconcileWork,
} from './signals';

export type RequestRow = typeof intranetReadConfirmationRequest.$inferSelect;

/** The hour reminders and checkpoints are due, in the reader's or the Organization's zone. */
const MORNING = LocalTime.of(9, 0);
/** The people area's subject kind of a Person, by name (the intranet does not import its kinds). */
/** How far back a return from an absence can still pause the follow-up. */
const AWAY_LOOKBACK_DAYS = 7;

// ---------------------------------------------------------------------------------------------
// Dates

/** `days` business days after `from` in a relationship's calendar, else weekdays (no place of work, or a stale dataset). */
export async function businessDaysAfter(ctx: OperationContext, relationshipId: Id | null, from: LocalDate, days: number): Promise<{ date: LocalDate; zone: TimeZone }> {
  if (relationshipId) {
    try {
      const calendar = await calendarOfRelationship(ctx, { relationshipId, date: from });
      const result = await addBusinessDays(ctx, { calendar, from, days, dayKind: 'labour' });
      if (result.status === 'found') return { date: result.date, zone: calendar.timeZone };
      return { date: addWeekdays(from, days), zone: calendar.timeZone };
    }
    catch (error) {
      if (!(error instanceof HuvelaError)) throw error;
    }
  }
  return { date: addWeekdays(from, days), zone: TimeZone.utc };
}

const morningOf = (date: LocalDate, zone: TimeZone) => Instant.fromLocal(date, MORNING, zone, 'compatible');

// ---------------------------------------------------------------------------------------------
// Who is addressed

/** Whether the subject is addressed by the published version today: a worker the Space admits and the Audience matches. */
export async function isAddressed(ctx: OperationContext, subject: Subject, row: PublicationRow, space: SpaceRow): Promise<boolean> {
  if (subject.viewer.stage !== 'worker') return false;
  if (spaceOpen(subject.viewer, await spaceFacts(ctx, subject, space)) !== null) return false;
  return row.audienceVersionId === null || matches(ctx, subject, row.audienceVersionId);
}

/** Whether a confirmation-required announcement may publish its current version now. */
export async function confirmationBlock(ctx: OperationContext, row: PublicationRow, on: LocalDate): Promise<ConfirmationRefusal | null> {
  const asks = await asksOf(ctx, row.id);
  if (!asks.confirmationRequired) return null;
  const space = await findSpace(ctx, row.spaceId);
  const version = await findVersion(ctx, row.currentVersionId!);
  const reach = await reachOf(ctx, { space, audienceVersionId: version.audienceVersionId, on });
  return confirmationRefusal({ addressed: reach.addressed.length, spaceKind: space.kind });
}

// ---------------------------------------------------------------------------------------------
// Requests

async function setBasis(ctx: CommandContext, publicationId: Id, versionId: Id, row: AnnouncementAsksRow | null): Promise<AnnouncementAsksRow> {
  if (row) {
    const [saved] = await ctx.tx.update(intranetAnnouncement).set({ basisVersionId: versionId })
      .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.id, row.id))).returning();
    return saved!;
  }
  const [saved] = await ctx.tx.insert(intranetAnnouncement).values({ organizationId: ctx.organization.id, publicationId, basisVersionId: versionId }).returning();
  return saved!;
}

const reminderKey = (requestId: Id, round: number, attempt = 0) => `remind:${requestId}:${round}${attempt > 0 ? `:${attempt}` : ''}`;

async function cancelReminders(ctx: CommandContext, requestIds: readonly Id[]): Promise<void> {
  for (const id of requestIds) {
    for (const round of [1, 2]) await cancel(ctx, confirmationReminderWork, { key: reminderKey(id, round) });
  }
}

interface NewRequest {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityIds: readonly Id[];
}

/** Stores requests for people of one version, with their due dates, stamps and reminders. */
async function createRequests(
  ctx: CommandContext,
  input: { readonly row: PublicationRow; readonly versionId: Id; readonly asks: AnnouncementAsks; readonly people: readonly NewRequest[]; readonly reason: RequestReason; readonly from: LocalDate },
): Promise<RequestRow[]> {
  if (input.people.length === 0) return [];
  const shared = detailCache(ctx, input.from);
  const dueDays = input.asks.dueDays ?? 1;
  const values = [];
  const reminders: { personId: Id; dates: { round: number; at: Instant }[] }[] = [];
  for (const person of input.people) {
    const due = await businessDaysAfter(ctx, person.relationshipId, input.from, dueDays);
    const offsets = reminderDays(dueDays);
    const dates: { round: number; at: Instant }[] = [];
    for (const [index, offset] of offsets.entries()) {
      const date = offset === dueDays ? due.date : (await businessDaysAfter(ctx, person.relationshipId, input.from, offset)).date;
      dates.push({ round: offsets.length === 1 ? 2 : index + 1, at: morningOf(date, due.zone) });
    }
    reminders.push({ personId: person.personId, dates });
    const legalEntityId = person.legalEntityIds[0] ?? null;
    values.push({
      organizationId: ctx.organization.id,
      publicationId: input.row.id,
      versionId: input.versionId,
      personId: person.personId,
      relationshipId: person.relationshipId,
      legalEntityId,
      dueOn: due.date,
      reason: input.reason,
      openStateShared: await shared(person.legalEntityIds),
    });
  }
  const rows = await ctx.tx.insert(intranetReadConfirmationRequest).values(values).onConflictDoNothing().returning();
  for (const request of rows) {
    for (const reminder of reminders.find(item => item.personId === request.personId)?.dates ?? []) {
      await schedule(ctx, confirmationReminderWork, {
        subject: { kind: readConfirmationRequestKind, id: request.id },
        key: reminderKey(request.id, reminder.round),
        due: reminder.at,
        payload: { requestId: request.id, round: reminder.round },
      });
    }
  }
  return rows;
}

/** The people of a list of Persons as requests need them: the first relationship in force and every Legal Entity. */
async function peopleOf(ctx: OperationContext, personIds: readonly Id[], on: LocalDate): Promise<NewRequest[]> {
  if (personIds.length === 0) return [];
  const facts = await relationshipFacts(ctx, { on, personIds });
  return [...personIds].map((personId) => {
    const own = facts.filter(item => item.personId === personId).sort((a, b) => a.relationshipId.localeCompare(b.relationshipId));
    return { personId, relationshipId: own[0]?.relationshipId ?? null, legalEntityIds: [...new Set(own.map(item => item.legalEntityId))].sort() };
  });
}

/** Tells the new requests' people, in the wording their stamp says. */
async function notifyRequested(ctx: CommandContext, row: PublicationRow, issuer: IssuerRow | null, requests: readonly RequestRow[], versionId: Id): Promise<void> {
  if (requests.length === 0) return;
  const version = await findVersion(ctx, versionId);
  const variants = (await variantsOf(ctx, [versionId])).get(versionId) ?? [];
  const title = (variants.find(variant => variant.locale === version.authoritativeLocale) ?? variants[0])?.title ?? '';
  for (const shared of [true, false]) {
    const group = requests.filter(request => request.openStateShared === shared);
    // One notification per due date, so that the date in it is the reader's own.
    const byDue = new Map<LocalDate, RequestRow[]>();
    for (const request of group) byDue.set(request.dueOn, [...(byDue.get(request.dueOn) ?? []), request]);
    for (const [dueOn, list] of byDue) {
      await emit(ctx, {
        type: shared ? confirmationRequestedType : confirmationRequestedQuietType,
        recipients: list.map(request => ({ personId: request.personId })),
        subject: { kind: publicationKind, id: row.id, legalEntityId: issuer?.legalEntityId ?? null },
        params: { title, issuer: issuer?.name ?? '', dueOn },
        key: `intranet.requested:${versionId}:${dueOn}:${shared ? 'shared' : 'quiet'}`,
      });
    }
  }
}

/** The due work of the readership checkpoints and the purge of first opens. */
async function scheduleReadership(ctx: CommandContext, row: PublicationRow, versionId: Id, enrolUntil: LocalDate | null): Promise<void> {
  const now = ctx.clock.now();
  const at: Partial<Record<Checkpoint, Instant>> = {
    day_3: Instant.plus(now, Duration.hours(72)),
    day_7: Instant.plus(now, Duration.hours(168)),
    ...(enrolUntil ? { due: morningOf(LocalDate.addDays(enrolUntil, 1), TimeZone.utc) } : {}),
    ...(row.expiresAt ? { expiry: row.expiresAt } : {}),
  };
  for (const checkpoint of CHECKPOINTS) {
    const due = at[checkpoint];
    if (!due) continue;
    await schedule(ctx, readershipCheckpointWork, {
      subject: { kind: publicationKind, id: row.id },
      key: `checkpoint:${versionId}:${checkpoint}`,
      due,
      payload: { publicationId: row.id, versionId, checkpoint },
    });
  }
}

/** Schedules the deletion of first opens 90 days after expiry. */
export async function schedulePurge(ctx: CommandContext, row: PublicationRow): Promise<void> {
  if (!row.expiresAt) return;
  await schedule(ctx, openPurgeWork, {
    subject: { kind: publicationKind, id: row.id },
    key: `purge:${row.id}`,
    due: Instant.plus(row.expiresAt, Duration.hours(24 * 90)),
    payload: { publicationId: row.id },
  });
}

/**
 * A version reached readers. Returns whether the announcement asks for confirmation, so that the
 * Publications group sends no second notice for an important one.
 */
export async function onRelease(ctx: CommandContext, input: { readonly row: PublicationRow; readonly version: VersionRow; readonly first: boolean; readonly issuer: IssuerRow }): Promise<{ readonly asked: boolean }> {
  const { row, version, first, issuer } = input;
  const material = first || version.changeKind === 'material';
  const own = await asksRow(ctx, row.id);
  const asks = await asksOf(ctx, row.id);
  const saved = material ? await setBasis(ctx, row.id, version.id, own) : own;
  await schedulePurge(ctx, row);
  if (!asks.confirmationRequired) return { asked: false };
  if (!material) return { asked: true };

  const now = ctx.clock.now();
  const today = intranetToday(ctx);
  const superseded = await ctx.tx.update(intranetReadConfirmationRequest)
    .set({ state: 'superseded', closedReason: 'superseded', closedAt: now })
    .where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.publicationId, row.id),
      eq(intranetReadConfirmationRequest.state, 'pending'),
      ne(intranetReadConfirmationRequest.versionId, version.id),
    )).returning({ id: intranetReadConfirmationRequest.id });
  await cancelReminders(ctx, superseded.map(item => item.id));

  const space = await findSpace(ctx, row.spaceId);
  const reach = await reachOf(ctx, { space, audienceVersionId: version.audienceVersionId, on: today });
  const people = await peopleOf(ctx, reach.addressed, today);
  const created = await createRequests(ctx, { row, versionId: version.id, asks, people, reason: 'publication', from: today });
  const latestDue = created.reduce<LocalDate | null>((latest, request) => (latest === null || request.dueOn > latest ? request.dueOn : latest), null);
  const enrolUntil = asks.enrolment === 'expiry'
    ? (row.expiresAt ? Instant.inZone(row.expiresAt, TimeZone.utc).date : null)
    : latestDue ?? addWeekdays(today, asks.dueDays ?? 1);
  if (saved) {
    await ctx.tx.update(intranetAnnouncement).set({ enrolUntil })
      .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.id, saved.id)));
  }
  await scheduleReadership(ctx, row, version.id, enrolUntil);
  await recordAuditEvent(ctx, {
    action: 'intranet.read_confirmation.requested',
    subject: { kind: publicationKind, id: row.id, ...(issuer.legalEntityId ? { legalEntityId: issuer.legalEntityId } : {}) },
    reason: first ? 'publication' : 'material_version',
    changes: [
      ...(saved ? [{ table: intranetAnnouncement, id: saved.id, fields: [{ column: intranetAnnouncement.basisVersionId, to: version.id }, { column: intranetAnnouncement.enrolUntil, to: enrolUntil }] }] : []),
      ...created.map(request => ({ table: intranetReadConfirmationRequest, id: request.id, fields: [intranetReadConfirmationRequest.state] })),
      ...superseded.map(request => ({ table: intranetReadConfirmationRequest, id: request.id, fields: [{ column: intranetReadConfirmationRequest.state, from: 'pending', to: 'superseded' }] })),
    ],
  });
  await notifyRequested(ctx, row, issuer, created, version.id);
  return { asked: true };
}

/** Closes the pending requests of a withdrawn announcement. */
export async function onWithdrawn(ctx: CommandContext, row: PublicationRow): Promise<void> {
  const closed = await ctx.tx.update(intranetReadConfirmationRequest)
    .set({ state: 'not_applicable', closedReason: 'withdrawn', closedAt: ctx.clock.now() })
    .where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.publicationId, row.id),
      eq(intranetReadConfirmationRequest.state, 'pending'),
    )).returning({ id: intranetReadConfirmationRequest.id });
  if (closed.length === 0) return;
  await cancelReminders(ctx, closed.map(item => item.id));
  await recordAuditEvent(ctx, {
    action: 'intranet.read_confirmation.closed',
    subject: { kind: publicationKind, id: row.id },
    reason: 'withdrawn',
    changes: closed.map(request => ({ table: intranetReadConfirmationRequest, id: request.id, fields: [{ column: intranetReadConfirmationRequest.state, from: 'pending', to: 'not_applicable' }] })),
  });
}

/** The published confirmation-required announcements still open to enrolment or with pending requests. */
async function liveAnnouncements(ctx: OperationContext): Promise<{ row: PublicationRow; asks: AnnouncementAsksRow }[]> {
  const rows = await ctx.tx.select({ publication: intranetPublication, asks: intranetAnnouncement }).from(intranetAnnouncement)
    .innerJoin(intranetPublication, and(eq(intranetPublication.organizationId, intranetAnnouncement.organizationId), eq(intranetPublication.id, intranetAnnouncement.publicationId)))
    .where(and(
      eq(intranetAnnouncement.organizationId, ctx.organization.id),
      eq(intranetAnnouncement.confirmationRequired, true),
      isNotNull(intranetAnnouncement.basisVersionId),
      eq(intranetPublication.lifecycle, 'published'),
    ));
  const now = ctx.clock.now();
  return rows.filter(item => item.publication.expiresAt === null || Instant.isAfter(item.publication.expiresAt, now)).map(item => ({ row: item.publication, asks: item.asks }));
}

/**
 * Asks a person who entered the Audience of a live announcement (while `enrol_until` has not
 * passed), and closes the pending request of a person who left it. A confirmed request stays.
 * Returns how many requests it created and closed.
 */
export async function reconcilePerson(ctx: CommandContext, personId: Id): Promise<{ readonly created: number; readonly closed: number }> {
  const today = intranetToday(ctx);
  const subject = await subjectOf(ctx, personId);
  let created = 0;
  let closed = 0;
  for (const { row, asks } of await liveAnnouncements(ctx)) {
    const versionId = asks.basisVersionId!;
    const space = await findSpace(ctx, row.spaceId);
    const addressed = await isAddressed(ctx, subject, row, space);
    const [request] = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.versionId, versionId),
      eq(intranetReadConfirmationRequest.personId, personId),
    ));
    if (request && request.state === 'pending' && !addressed) {
      await ctx.tx.update(intranetReadConfirmationRequest)
        .set({ state: 'not_applicable', closedReason: 'left_audience', closedAt: ctx.clock.now(), version: request.version + 1 })
        .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), eq(intranetReadConfirmationRequest.id, request.id)));
      await cancelReminders(ctx, [request.id]);
      await recordAuditEvent(ctx, {
        action: 'intranet.read_confirmation.closed',
        subject: { kind: readConfirmationRequestKind, id: request.id, personId },
        reason: 'left_audience',
        changes: [{ table: intranetReadConfirmationRequest, id: request.id, fields: [{ column: intranetReadConfirmationRequest.state, from: 'pending', to: 'not_applicable' }] }],
      });
      closed += 1;
      continue;
    }
    const enrolOpen = asks.enrolUntil === null || today <= asks.enrolUntil;
    if (request || !addressed || !enrolOpen) continue;
    const people = await peopleOf(ctx, [personId], today);
    const rows = await createRequests(ctx, { row, versionId, asks, people, reason: 'late_entry', from: today });
    if (rows.length === 0) continue;
    await recordAuditEvent(ctx, {
      action: 'intranet.read_confirmation.requested',
      subject: { kind: readConfirmationRequestKind, id: rows[0]!.id, personId },
      reason: 'late_entry',
      changes: rows.map(item => ({ table: intranetReadConfirmationRequest, id: item.id, fields: [intranetReadConfirmationRequest.state, intranetReadConfirmationRequest.reason] })),
    });
    await notifyRequested(ctx, row, row.issuerId ? await findIssuer(ctx, row.issuerId) : null, rows, versionId);
    created += rows.length;
  }
  return { created, closed };
}

/** A people event about a person: reconcile now, or on the day it takes effect. */
export async function onPersonChanged(ctx: CommandContext, input: { readonly personId: Id; readonly effectiveDate: LocalDate }): Promise<void> {
  const today = intranetToday(ctx);
  // The day after too: a relationship that ends on the effective date still counts that day.
  for (const date of [input.effectiveDate, LocalDate.addDays(input.effectiveDate, 1)]) {
    if (date > today) {
      await schedule(ctx, reconcileWork, {
        subject: { kind: PERSON_KIND, id: input.personId },
        key: `reconcile:${input.personId}:${date}`,
        due: Instant.startOfDay(date, TimeZone.utc),
        payload: { personId: input.personId },
      });
    }
  }
  await reconcileAudited(ctx, input.personId);
}

/** `reconcilePerson`, recording an Audit Event even when nothing changed (the due work and the people events). */
export async function reconcileAudited(ctx: CommandContext, personId: Id): Promise<void> {
  const result = await reconcilePerson(ctx, personId);
  if (result.created === 0 && result.closed === 0) {
    await recordAuditEvent(ctx, { action: 'intranet.read_confirmation.reconciled', subject: { kind: PERSON_KIND, id: personId, personId }, reason: 'nothing_changed' });
  }
}

// ---------------------------------------------------------------------------------------------
// Facts of the Follow-up List

/** The requests of one version, for everyone or for some people. */
export async function requestsOf(ctx: OperationContext, versionId: Id, personIds?: readonly Id[]): Promise<RequestRow[]> {
  if (personIds && personIds.length === 0) return [];
  return ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, versionId),
    personIds ? inArray(intranetReadConfirmationRequest.personId, [...personIds]) : undefined,
  ));
}

/** The Legal Entities each person is addressed through today: those of every relationship in force. */
export async function legalEntitiesOf(ctx: OperationContext, personIds: readonly Id[], on: LocalDate): Promise<Map<Id, Id[]>> {
  const found = new Map<Id, Id[]>();
  if (personIds.length === 0) return found;
  for (const item of await relationshipFacts(ctx, { on, personIds })) {
    const list = found.get(item.personId) ?? [];
    if (!list.includes(item.legalEntityId)) list.push(item.legalEntityId);
    found.set(item.personId, list);
  }
  return found;
}

/** Who opened a version, among some people. */
export async function openedAmong(ctx: OperationContext, versionId: Id, personIds: readonly Id[]): Promise<Set<Id>> {
  if (personIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ personId: intranetAnnouncementOpen.personId }).from(intranetAnnouncementOpen).where(and(
    eq(intranetAnnouncementOpen.organizationId, ctx.organization.id),
    eq(intranetAnnouncementOpen.versionId, versionId),
    inArray(intranetAnnouncementOpen.personId, [...personIds]),
  ));
  return new Set(rows.map(row => row.personId));
}

/** Who has an Attestation standing for a version, among some people. */
export async function attestedAmong(ctx: OperationContext, versionId: Id, personIds: readonly Id[]): Promise<Set<Id>> {
  if (personIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ personId: intranetAttestation.personId }).from(intranetAttestation).where(and(
    eq(intranetAttestation.organizationId, ctx.organization.id),
    eq(intranetAttestation.versionId, versionId),
    eq(intranetAttestation.state, 'standing'),
    inArray(intranetAttestation.personId, [...personIds]),
  ));
  return new Set(rows.map(row => row.personId));
}

/**
 * How each person can reach the announcement: with a linked sign-in; only at a kiosk, with a Worker
 * PIN (or a code still valid to set one) and no sign-in; or not at all.
 */
export async function reachAmong(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, Reach>> {
  const found = new Map<Id, Reach>();
  const unlinked: Id[] = [];
  for (const personId of personIds) {
    if (await linkedUserOf(ctx, personId)) found.set(personId, 'personal');
    else unlinked.push(personId);
  }
  const kiosk = await kioskReachable(ctx, { personIds: unlinked });
  for (const personId of unlinked) found.set(personId, kiosk.has(personId) ? 'kiosk_only' : 'no_sign_in');
  return found;
}

/** The relationships away on a date, by the absence overlays (full days only, no reason). */
async function awayOn(ctx: OperationContext, relationshipIds: readonly Id[], date: LocalDate): Promise<Map<Id, LocalDate | null>> {
  const away = new Map<Id, LocalDate | null>();
  if (relationshipIds.length === 0) return away;
  for (const overlay of absenceOverlays()) {
    for (const [id, absence] of await overlay.away(ctx, { relationshipIds, date })) {
      if (absence.coverage === 'full_day' && !away.has(id)) away.set(id, absence.to);
    }
  }
  return away;
}

/**
 * Whose follow-up is paused today, among requests: away today, or back from an absence for less
 * than two business days of their calendar.
 */
export async function pausedAmong(ctx: OperationContext, requests: readonly Pick<RequestRow, 'personId' | 'relationshipId'>[], today: LocalDate): Promise<Set<Id>> {
  const paused = new Set<Id>();
  const byRelationship = new Map<Id, Id>();
  for (const request of requests) if (request.relationshipId) byRelationship.set(request.relationshipId, request.personId);
  const ids = [...byRelationship.keys()];
  if (ids.length === 0) return paused;
  const lastAway = new Map<Id, LocalDate>();
  const awayToday = await awayOn(ctx, ids, today);
  for (const id of awayToday.keys()) paused.add(byRelationship.get(id)!);
  for (let back = 1; back <= AWAY_LOOKBACK_DAYS; back += 1) {
    const date = LocalDate.addDays(today, -back);
    const left = ids.filter(id => !awayToday.has(id) && !lastAway.has(id));
    if (left.length === 0) break;
    for (const id of (await awayOn(ctx, left, date)).keys()) lastAway.set(id, date);
  }
  for (const [relationshipId, last] of lastAway) {
    const resumeOn = (await businessDaysAfter(ctx, relationshipId, last, PAUSE_AFTER_RETURN)).date;
    if (followUpPaused({ today, awayToday: false, resumeOn })) paused.add(byRelationship.get(relationshipId)!);
  }
  return paused;
}

// ---------------------------------------------------------------------------------------------
// Due work

/** An automatic reminder: only to a person still pending, not told in person and not paused; a paused one waits. */
export async function onReminderDue(ctx: CommandContext, payload: { readonly requestId: Id; readonly round: number }, attempt = 0): Promise<void> {
  const [request] = await ctx.tx.select().from(intranetReadConfirmationRequest)
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), eq(intranetReadConfirmationRequest.id, payload.requestId)));
  const subject = { kind: readConfirmationRequestKind, id: payload.requestId, ...(request ? { personId: request.personId } : {}) };
  if (!request || request.state !== 'pending') {
    await recordAuditEvent(ctx, { action: 'intranet.read_confirmation.reminder_skipped', subject, reason: 'not_pending' });
    return;
  }
  const today = intranetToday(ctx);
  if ((await attestedAmong(ctx, request.versionId, [request.personId])).has(request.personId)) {
    await recordAuditEvent(ctx, { action: 'intranet.read_confirmation.reminder_skipped', subject, reason: 'told_in_person' });
    return;
  }
  if ((await pausedAmong(ctx, [request], today)).has(request.personId)) {
    // Not overdue while away: the reminder waits until the follow-up resumes.
    const next = (await businessDaysAfter(ctx, request.relationshipId, today, PAUSE_AFTER_RETURN + 1));
    await schedule(ctx, confirmationReminderWork, {
      subject: { kind: readConfirmationRequestKind, id: request.id },
      key: reminderKey(request.id, payload.round, attempt + 1),
      due: morningOf(next.date, next.zone),
      payload: { requestId: request.id, round: payload.round },
    });
    await recordAuditEvent(ctx, { action: 'intranet.read_confirmation.reminder_postponed', subject, reason: 'away' });
    return;
  }
  await sendReminder(ctx, request, `intranet.reminder:${request.id}:${payload.round}`);
}

/** One reminder to one person, in the same words for everyone. */
export async function sendReminder(ctx: CommandContext, request: RequestRow, key: string): Promise<void> {
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, request.publicationId)));
  if (!row) return;
  const version = await findVersion(ctx, request.versionId);
  const variants = (await variantsOf(ctx, [version.id])).get(version.id) ?? [];
  const title = (variants.find(variant => variant.locale === version.authoritativeLocale) ?? variants[0])?.title ?? '';
  await emit(ctx, {
    type: confirmationReminderType,
    recipients: [{ personId: request.personId }],
    subject: { kind: publicationKind, id: row.id },
    params: { title, dueOn: request.dueOn },
    key,
  });
  await ctx.tx.update(intranetReadConfirmationRequest).set({ remindersSent: request.remindersSent + 1, version: request.version + 1 })
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), eq(intranetReadConfirmationRequest.id, request.id)));
  await recordAuditEvent(ctx, {
    action: 'intranet.read_confirmation.reminded',
    subject: { kind: readConfirmationRequestKind, id: request.id, personId: request.personId },
    changes: [{ table: intranetReadConfirmationRequest, id: request.id, fields: [{ column: intranetReadConfirmationRequest.remindersSent, from: request.remindersSent, to: request.remindersSent + 1 }] }],
  });
}

/** Deletes the first opens of an announcement 90 days after it expired; the counters stay. */
export async function onPurgeDue(ctx: CommandContext, publicationId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, publicationId)));
  const now = ctx.clock.now();
  const subject = { kind: publicationKind, id: publicationId };
  if (!row || row.expiresAt === null || Instant.isAfter(Instant.plus(row.expiresAt, Duration.hours(24 * 90)), now)) {
    await recordAuditEvent(ctx, { action: 'intranet.announcement_open.purge_skipped', subject, reason: row?.expiresAt ? 'not_due' : 'no_expiry' });
    return;
  }
  const deleted = await ctx.tx.delete(intranetAnnouncementOpen)
    .where(and(eq(intranetAnnouncementOpen.organizationId, ctx.organization.id), eq(intranetAnnouncementOpen.publicationId, publicationId)))
    .returning({ id: intranetAnnouncementOpen.id });
  await recordAuditEvent(ctx, {
    action: 'intranet.announcement_open.purged',
    subject,
    reason: 'retention',
    changes: deleted.map(item => ({ table: intranetAnnouncementOpen, id: item.id, fields: [intranetAnnouncementOpen.firstOpenedOn] })),
  });
}

/** Opens of announcements expired more than 90 days ago, for a sweep that missed its due work. */
export async function expiredOpenIds(ctx: OperationContext): Promise<Id[]> {
  const cutoff = Instant.minus(ctx.clock.now(), Duration.hours(24 * 90));
  const rows = await ctx.tx.selectDistinct({ id: intranetPublication.id }).from(intranetPublication)
    .innerJoin(intranetAnnouncementOpen, and(eq(intranetAnnouncementOpen.organizationId, intranetPublication.organizationId), eq(intranetAnnouncementOpen.publicationId, intranetPublication.id)))
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), isNotNull(intranetPublication.expiresAt), lt(intranetPublication.expiresAt, cutoff)));
  return rows.map(row => row.id);
}
