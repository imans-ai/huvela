import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { snapshotAudience } from '../../../kernel/audience';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { cleanVariants, addVersion } from '../publications/content';
import { noPermission } from '../publications/errors';
import { INTRANET_POST, INTRANET_VIEW, publicationKind } from '../publications/kinds';
import { postingRuleOf } from '../publications/posts';
import { intranetPublication } from '../publications/schema';
import { publicationPublished } from '../publications/signals';
import { type SpaceRow, readerOf, subjectOf, openSpaces } from '../publications/visibility';
import { communityRoles, membershipOf } from '../spaces/membership';
import { cleanText, ensureCompanySpace, findSpace, ownsSpace, spaceAudience } from '../spaces/spaces';
import { type Frequency, type Timing, type TimingInput, occurrences, refuseEvent, shiftTiming, timingOf } from './domain';
import { auditEvent, countsOf, eventSubject, isOrganiser, loadEvent, mayRespond, requireUpcoming, responsesOf, seesEvent, visibleEvent } from './records';
import { frequencies, intranetEvent, intranetEventOrganiser, intranetEventResponse, intranetEventSeries, rsvpModes } from './schema';
import { changedNotice, invitedNotice, notifyEvent, promotedNotice } from './signals';
import { trackResponse } from './privacy';
import { scheduleReminder } from './maintenance';

export const MANAGE = 'huvela.intranet.events_manage';

export interface SaveEventInput {
  readonly id?: Id;
  readonly spaceId?: Id;
  readonly title: string;
  readonly bodyHtml: string;
  readonly locale?: string;
  readonly timing: TimingInput;
  readonly place?: string | null;
  readonly link?: string | null;
  readonly rsvp?: (typeof rsvpModes)[number];
  readonly capacity?: number | null;
  readonly photographyNotice?: string | null;
  readonly offHours?: boolean;
  readonly reminderDays?: number;
  readonly organiserIds?: readonly Id[];
  readonly invitees?: readonly Id[];
  readonly inviteAudience?: unknown;
  readonly series?: { readonly frequency: Frequency; readonly until: string };
  readonly scope?: 'one' | 'following' | 'future';
}

export async function canCreateIn(ctx: CommandContext | Parameters<typeof readerOf>[0], space: SpaceRow, reader: Awaited<ReturnType<typeof readerOf>>) {
  if (space.state !== 'active' || reader.viewer.stage !== 'worker' || !reader.personId) return false;
  if (!(await openSpaces(ctx, reader)).has(space.id)) return false;
  if (space.kind === 'company') return ctx.can(MANAGE);
  if (space.kind === 'community') {
    if ((await membershipOf(ctx, space.id, reader.personId))?.state !== 'member') return false;
    if ((await communityRoles(ctx, space)).some(role => role.personId === reader.personId)) return true;
  }
  if (space.kind !== 'rule_bound' && space.kind !== 'community') return false;
  return await ownsSpace(ctx, space, reader.personId) || (ctx.can(INTRANET_POST) && await postingRuleOf(ctx, space) === 'members');
}

function fieldsOf(input: SaveEventInput) {
  const rsvp = input.rsvp ?? 'none';
  const capacity = input.capacity ?? null;
  const reminderDays = input.reminderDays ?? 1;
  if (!rsvpModes.includes(rsvp)) throw refuseEvent('invalid_input', 'invalid_rsvp');
  if (capacity !== null && (rsvp === 'none' || !Number.isInteger(capacity) || capacity < 1 || capacity > 100000)) throw refuseEvent('invalid_input', 'invalid_capacity');
  if (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 30) throw refuseEvent('invalid_input', 'invalid_reminder');
  if (rsvp !== 'invite' && (input.invitees?.length || input.inviteAudience)) throw refuseEvent('invalid_input', 'invalid_rsvp');
  const place = cleanText(input.place, 300, 'place', false);
  const link = cleanText(input.link, 2000, 'link', false);
  if (!place && !link) throw refuseEvent('invalid_input', 'location_required');
  if (link) {
    const parsed = URL.canParse(link) ? new URL(link) : null;
    if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) throw refuseEvent('invalid_input', 'invalid_link');
  }
  return { place, link, rsvp, capacity, reminderDays, offHours: input.offHours ?? false, photographyNotice: cleanText(input.photographyNotice, 500, 'photographyNotice', false) };
}

async function writeContent(ctx: CommandContext, publication: typeof intranetPublication.$inferSelect, content: ReturnType<typeof cleanVariants>, first: boolean) {
  const { version, changes } = await addVersion(ctx, {
    publicationId: publication.id,
    content: { ...content, category: 'event', priority: 'normal', audienceVersionId: null },
    changeKind: 'material', changeNote: null,
  });
  await ctx.tx.update(intranetPublication).set({ currentVersionId: version.id, publishedVersionId: version.id, version: first ? 1 : publication.version + 1 })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, publication.id)));
  const subject = { kind: publicationKind, id: publication.id };
  await recordAuditEvent(ctx, { action: `intranet.event.${first ? 'published' : 'edited'}`, subject, changes: [{ table: intranetPublication, id: publication.id, fields: [intranetPublication.publishedVersionId] }, ...changes] });
  await publish(ctx, publicationPublished, { subject, data: { publicationId: publication.id, kind: 'event', spaceId: publication.spaceId, versionId: version.id, number: version.number, first } });
}

export const saveEvent = defineCommand('intranet.saveEvent', async (ctx, input: SaveEventInput): Promise<{ id: Id; version: number; occurrenceIds: Id[] }> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const reader = await readerOf(ctx);
  if (!reader.personId) throw refuseEvent('no_access', 'cannot_manage_event');
  const fields = fieldsOf(input);
  const timing = timingOf(input.timing);
  if (!Instant.isBefore(ctx.clock.now(), timing.startsAt)) throw refuseEvent('invalid_input', 'invalid_timing');
  const locale = input.locale ?? 'pt-br';
  const content = cleanVariants({ authoritativeLocale: locale, variants: [{ locale, title: input.title, bodyHtml: input.bodyHtml }] });
  const initial = input.id ? await visibleEvent(ctx, input.id) : null;
  if (initial && input.spaceId && input.spaceId !== initial.publication.spaceId) throw refuseEvent('invalid_input', 'space_fixed');
  const spaceId = initial?.publication.spaceId ?? input.spaceId;
  const space = spaceId ? await findSpace(ctx, spaceId, { lock: true }) : await ensureCompanySpace(ctx);
  const current = input.id ? await visibleEvent(ctx, input.id, true) : null;
  if (!await canCreateIn(ctx, space, reader) || (input.inviteAudience && !ctx.can(MANAGE))) throw refuseEvent('no_access', 'cannot_manage_event');
  const inviteAudienceId = input.inviteAudience ? await spaceAudience(ctx, { definition: input.inviteAudience, current: null }) : null;
  const explicit = [...new Set(input.invitees ?? [])];
  const organisers = [...new Set([reader.personId, ...(input.organiserIds ?? [])])];
  if (explicit.length > 1000 || organisers.length > 30) throw refuseEvent('invalid_input', 'too_many_people');

  if (current) {
    if (!await canManage(ctx, current.row, space, reader)) throw refuseEvent('no_access', 'cannot_manage_event');
    ctx.expectVersion(current.row.version);
    requireUpcoming(ctx, current.row);
    if (input.series || (input.scope && !['one', 'following', 'future'].includes(input.scope))) throw refuseEvent('invalid_input', 'series_limit');
    const baseDay = (value: { startsAt: Instant; zone: string }) => Instant.inZone(value.startsAt, TimeZone.parse(value.zone)).date;
    const scope = input.scope ?? 'one';
    if (scope !== 'one' && !current.row.seriesId) throw refuseEvent('invalid_input', 'series_limit');
    let seriesId = scope === 'one' ? null : current.row.seriesId;
    const previousSeries = current.row.seriesId;
    // Serialize series writes at the Space before selecting the rest of the occurrences. The
    // occurrence version is still checked independently by the caller and by each row lock.
    let ids = [current.row.publicationId];
    if (previousSeries && scope !== 'one') {
      const [series] = await ctx.tx.select().from(intranetEventSeries).where(and(eq(intranetEventSeries.organizationId, ctx.organization.id), eq(intranetEventSeries.id, previousSeries)));
      if (!series) throw refuseEvent('domain_rule_violated', 'event_closed');
      const rows = await ctx.tx.select().from(intranetEvent).where(and(eq(intranetEvent.organizationId, ctx.organization.id), eq(intranetEvent.seriesId, previousSeries)));
      ids = [current.row.publicationId, ...rows.filter(row => row.id !== current.row.id && row.startsAt > ctx.clock.now()
        && (scope === 'future' || row.startsAt > current.row.startsAt) && ['scheduled', 'postponed'].includes(row.status)).map(row => row.publicationId).sort()];
      if (scope === 'following') {
        const [fork] = await ctx.tx.insert(intranetEventSeries).values({ organizationId: ctx.organization.id, frequency: series.frequency, until: series.until }).returning();
        seriesId = fork!.id;
        await recordAuditEvent(ctx, { action: 'intranet.event.series_split', subject: eventSubject(current.row), changes: [{ table: intranetEventSeries, id: fork!.id, fields: [intranetEventSeries.frequency, intranetEventSeries.until] }] });
      }
    }
    for (const id of ids) {
      const { row, publication } = id === current.row.publicationId ? current : await loadEvent(ctx, id, true);
      requireUpcoming(ctx, row);
      if (id !== current.row.publicationId && row.seriesId !== previousSeries) throw refuseEvent('domain_rule_violated', 'event_closed');
      const responses = await responsesOf(ctx, row);
      // Existing responses are never reassigned to another occurrence or dropped by an edit.
      if (fields.rsvp !== row.rsvp || (fields.capacity !== null && fields.capacity < countsOf(row, responses).going)
        || input.invitees !== undefined || input.inviteAudience !== undefined || input.organiserIds !== undefined) throw refuseEvent('invalid_input', 'fixed_participation');
      const offset = LocalDate.daysBetween(baseDay(current.row), baseDay(row));
      const next = shiftTiming(timing, date => LocalDate.addDays(date, offset));
      if (next.startsAt <= ctx.clock.now()) throw refuseEvent('invalid_input', 'invalid_timing');
      const [saved] = await ctx.tx.update(intranetEvent).set({ ...fields, ...next, seriesId, version: row.version + 1 })
        .where(and(eq(intranetEvent.organizationId, ctx.organization.id), eq(intranetEvent.id, row.id))).returning();
      await writeContent(ctx, publication, content, false);
      await auditEvent(ctx, saved!, 'updated');
      for (const response of responses) await trackResponse(ctx, saved!, response);
      await scheduleReminder(ctx, saved!, reader.personId);
      await promote(ctx, saved!);
      await notifyEvent(ctx, saved!, changedNotice, responses.filter(response => response.invited || response.state === 'going' || response.state === 'waitlisted').map(response => response.personId), `edited:${saved!.version}`);
    }
    return { id: current.row.publicationId, version: current.row.version + 1, occurrenceIds: ids };
  }

  let seriesId: Id | null = null;
  let times: Timing[] = [timing];
  if (input.series) {
    if (!frequencies.includes(input.series.frequency)) throw refuseEvent('invalid_input', 'series_limit');
    const until = LocalDate.parse(input.series.until);
    times = occurrences(timing, input.series.frequency, until);
    const [series] = await ctx.tx.insert(intranetEventSeries).values({ organizationId: ctx.organization.id, frequency: input.series.frequency, until }).returning();
    seriesId = series!.id;
  }
  const candidates = inviteAudienceId ? await snapshotAudience(ctx, { version: inviteAudienceId, on: reader.on }) : [];
  const ids: Id[] = [];
  for (const time of times) {
    const [publication] = await ctx.tx.insert(intranetPublication).values({ organizationId: ctx.organization.id, spaceId: space.id, kind: 'event', category: 'event', lifecycle: 'published', publishedAt: ctx.clock.now(), authorPersonId: reader.personId }).returning();
    const [created] = await ctx.tx.insert(intranetEvent).values({ organizationId: ctx.organization.id, publicationId: publication!.id, ...fields, ...time, seriesId, inviteAudienceId }).returning();
    for (const personId of new Set([...explicit, ...organisers])) {
      if (!await seesEvent(ctx, await subjectOf(ctx, personId), publication!)) throw refuseEvent('invalid_input', 'person_outside_space');
    }
    const hosts = await ctx.tx.insert(intranetEventOrganiser).values(organisers.map(personId => ({ organizationId: ctx.organization.id, eventId: created!.id, personId }))).returning();
    const invitations = explicit.length > 0 ? await ctx.tx.insert(intranetEventResponse).values(explicit.map(personId => ({ organizationId: ctx.organization.id, eventId: created!.id, personId, invited: true, state: 'invited' as const }))).returning() : [];
    await writeContent(ctx, publication!, content, true);
    await recordAuditEvent(ctx, { action: 'intranet.event.created', subject: eventSubject(created!), changes: [
      { table: intranetEvent, id: created!.id, fields: [intranetEvent.startsAt, intranetEvent.endsAt, intranetEvent.rsvp] },
      ...hosts.map(host => ({ table: intranetEventOrganiser, id: host.id, fields: [intranetEventOrganiser.personId] })),
      ...invitations.map(invite => ({ table: intranetEventResponse, id: invite.id, fields: [intranetEventResponse.state] })),
      ...(seriesId && ids.length === 0 ? [{ table: intranetEventSeries, id: seriesId, fields: [intranetEventSeries.frequency, intranetEventSeries.until] }] : []),
    ] });
    await notifyEvent(ctx, created!, invitedNotice, [...explicit, ...candidates], 'invited');
    for (const response of invitations) await trackResponse(ctx, created!, response);
    await scheduleReminder(ctx, created!, reader.personId);
    ids.push(publication!.id);
  }
  return { id: ids[0]!, version: 1, occurrenceIds: ids };
});

export const respondToEvent = defineCommand('intranet.respondToEvent', async (ctx, input: { id: Id; response: 'going' | 'not_going'; prefersNoPhoto?: boolean }) => {
  const { row, reader } = await visibleEvent(ctx, input.id, true);
  if (input.response !== 'going' && input.response !== 'not_going') throw refuseEvent('invalid_input', 'invalid_rsvp');
  const responses = await responsesOf(ctx, row);
  const own = responses.find(item => item.personId === reader.personId);
  if (!reader.personId || !mayRespond(row, reader, own)) throw refuseEvent('no_access', 'cannot_respond');
  if (input.prefersNoPhoto && !row.photographyNotice) throw refuseEvent('invalid_input', 'no_photography_notice');
  const state = input.response === 'not_going' || own?.state === 'going' || row.capacity === null || countsOf(row, responses).going < row.capacity ? input.response : 'waitlisted';
  const queueOrder = state === 'waitlisted'
    ? (own?.state === 'waitlisted' ? own.queueOrder : (responses.at(-1)?.queueOrder ?? 0) + 1)
    : 0;
  const values = { state, queueOrder, respondedAt: own?.state === state && own.respondedAt ? own.respondedAt : ctx.clock.now(), prefersNoPhoto: input.prefersNoPhoto ?? own?.prefersNoPhoto ?? false } as const;
  ctx.expectVersion(row.version);
  const [response] = await ctx.tx.insert(intranetEventResponse).values({ ...values, organizationId: ctx.organization.id, eventId: row.id, personId: reader.personId })
    .onConflictDoUpdate({ target: [intranetEventResponse.organizationId, intranetEventResponse.eventId, intranetEventResponse.personId], set: values }).returning();
  await recordAuditEvent(ctx, { action: 'intranet.event.responded', subject: eventSubject(row), changes: [{ table: intranetEventResponse, id: response!.id, fields: [intranetEventResponse.state, intranetEventResponse.prefersNoPhoto] }] });
  await trackResponse(ctx, row, response!);
  if (own?.state === 'going' && state !== 'going') await promote(ctx, row);
  return { state };
});

export async function promote(ctx: CommandContext, row: typeof intranetEvent.$inferSelect) {
  const responses = await responsesOf(ctx, row);
  let seats = row.capacity === null ? responses.length : row.capacity - countsOf(row, responses).going;
  const { publication } = await loadEvent(ctx, row.publicationId);
  for (const response of responses) {
    if (seats <= 0) break;
    if (response.state !== 'waitlisted') continue;
    const subject = await subjectOf(ctx, response.personId);
    if (!await seesEvent(ctx, subject, publication) || !mayRespond(row, subject, response)) continue;
    await ctx.tx.update(intranetEventResponse).set({ state: 'going' }).where(and(eq(intranetEventResponse.organizationId, ctx.organization.id), eq(intranetEventResponse.id, response.id)));
    await recordAuditEvent(ctx, { action: 'intranet.event.promoted', subject: eventSubject(row), changes: [{ table: intranetEventResponse, id: response.id, fields: [intranetEventResponse.state] }] });
    await notifyEvent(ctx, row, promotedNotice, [response.personId], `promoted:${response.id}:${response.respondedAt}`);
    seats--;
  }
}

export async function canManage(ctx: Parameters<typeof readerOf>[0], row: typeof intranetEvent.$inferSelect, space: SpaceRow, reader: Awaited<ReturnType<typeof readerOf>>) {
  if (space.state !== 'active' || !reader.personId) return false;
  return await isOrganiser(ctx, row, reader.personId) || (space.kind === 'company' && ctx.can(MANAGE))
    || await ownsSpace(ctx, space, reader.personId)
    || (space.kind === 'community' && (await communityRoles(ctx, space)).some(role => role.personId === reader.personId));
}

function transition(status: 'cancelled' | 'postponed' | 'held', name: string) {
  return defineCommand(`intranet.${name}`, async (ctx, input: { id: Id; timing?: TimingInput }) => {
    const { row, publication, reader } = await visibleEvent(ctx, input.id, true);
    if (!await canManage(ctx, row, await findSpace(ctx, publication.spaceId), reader)) throw refuseEvent('no_access', 'cannot_manage_event');
    ctx.expectVersion(row.version);
    if (status === 'held') {
      if (!['scheduled', 'postponed'].includes(row.status) || row.endsAt > ctx.clock.now()) throw refuseEvent('domain_rule_violated', 'event_not_ended');
    }
    else requireUpcoming(ctx, row);
    const timing = status === 'postponed' && input.timing ? timingOf(input.timing) : null;
    if (status === 'postponed' && (!timing || timing.startsAt <= ctx.clock.now())) throw refuseEvent('invalid_input', 'invalid_timing');
    const responses = await responsesOf(ctx, row);
    const [saved] = await ctx.tx.update(intranetEvent).set({ ...timing, status, seriesId: status === 'postponed' ? null : row.seriesId, version: row.version + 1 })
      .where(and(eq(intranetEvent.organizationId, ctx.organization.id), eq(intranetEvent.id, row.id))).returning();
    await auditEvent(ctx, saved!, status);
    if (status === 'postponed') {
      for (const response of responses) await trackResponse(ctx, saved!, response);
      if (reader.personId) await scheduleReminder(ctx, saved!, reader.personId);
    }
    if (status !== 'held') await notifyEvent(ctx, saved!, changedNotice, responses.filter(response => response.invited || response.state === 'going' || response.state === 'waitlisted').map(response => response.personId), `${status}:${saved!.version}`);
    if (status === 'cancelled') {
      for (const response of responses.filter(item => item.state === 'going' || item.state === 'waitlisted' || item.state === 'invited')) {
        await ctx.tx.update(intranetEventResponse).set({ state: 'cancelled' }).where(and(eq(intranetEventResponse.organizationId, ctx.organization.id), eq(intranetEventResponse.id, response.id)));
        await recordAuditEvent(ctx, { action: 'intranet.event.response_cancelled', subject: eventSubject(row), changes: [{ table: intranetEventResponse, id: response.id, fields: [intranetEventResponse.state] }] });
      }
    }
    return { id: input.id, version: saved!.version, status };
  });
}

export const cancelEvent = transition('cancelled', 'cancelEvent');
export const postponeEvent = transition('postponed', 'postponeEvent');
export const markEventHeld = transition('held', 'markEventHeld');
