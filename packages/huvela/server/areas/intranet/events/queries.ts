import { and, eq, gt, lt } from 'drizzle-orm';
import { writeAccessLog } from '../../../kernel/audit';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { variantsOf } from '../publications/content';
import { notFound } from '../publications/errors';
import { INTRANET_VIEW, intranetToday } from '../publications/kinds';
import { personLabels } from '../publications/names';
import { intranetPublication } from '../publications/schema';
import { openSpaces, readerOf, visibleTo } from '../publications/visibility';
import { findSpace } from '../spaces/spaces';
import { MANAGE, canCreateIn, canManage } from './commands';
import { refuseEvent } from './domain';
import { type EventWindow, type SourceEntry, eventSources } from './ports';
import { type EventRow, countsOf, eventPage, eventSubject, isOrganiser, mayRespond, responsesOf, seesEvent, visibleEvent } from './records';
import { intranetEvent } from './schema';

function datesOf(row: EventRow) {
  const zone = TimeZone.parse(row.zone);
  return { from: Instant.inZone(row.startsAt, zone).date, to: Instant.inZone(row.endsAt, zone).date };
}

function occurrenceOf(row: EventRow) {
  return { id: row.publicationId, status: row.status, startsAt: row.startsAt, endsAt: row.endsAt, allDay: row.allDay, zone: row.zone, ...datesOf(row) };
}

export const event = defineQuery('intranet.event', async (ctx, input: { id: Id }) => {
  const { row, publication, reader } = await visibleEvent(ctx, input.id);
  const variant = publication.publishedVersionId ? (await variantsOf(ctx, [publication.publishedVersionId])).get(publication.publishedVersionId)?.[0] : null;
  if (!variant) throw notFound('publication');
  const responses = await responsesOf(ctx, row);
  const own = responses.find(response => response.personId === reader.personId);
  const organiser = await isOrganiser(ctx, row, reader.personId);
  const canRespond = mayRespond(row, reader, own);
  const labels = organiser ? await personLabels(ctx, responses.map(response => response.personId)) : null;
  if (organiser) await writeAccessLog(ctx, { allowedBy: { rule: 'intranet.event_organiser' }, access: 'read', subjects: { kind: eventSubject(row).kind, ids: [row.publicationId] }, dataClasses: ['intranet_activity'], logAllClasses: true });
  return {
    ...occurrenceOf(row), title: variant.title, bodyHtml: variant.bodyHtml, locale: variant.locale,
    version: row.version, series: row.seriesId !== null, place: row.place, link: row.link, rsvp: row.rsvp,
    startsLocal: `${Instant.inZone(row.startsAt, TimeZone.parse(row.zone)).date}T${Instant.inZone(row.startsAt, TimeZone.parse(row.zone)).time}`,
    endsLocal: `${Instant.inZone(row.endsAt, TimeZone.parse(row.zone)).date}T${Instant.inZone(row.endsAt, TimeZone.parse(row.zone)).time}`,
    capacity: row.capacity, offHours: row.offHours, photographyNotice: row.photographyNotice, reminderDays: row.reminderDays,
    canRespond, canManage: await canManage(ctx, row, await findSpace(ctx, publication.spaceId), reader),
    counts: countsOf(row, responses), myResponse: own?.state ?? (canRespond && row.rsvp === 'invite' ? 'invited' : null), myPhotoPreference: own?.prefersNoPhoto ?? false,
    responses: organiser ? responses.map(({ personId, state, prefersNoPhoto }) => ({ personId, state, prefersNoPhoto, name: labels?.get(personId)?.name ?? null })) : null,
  };
});

interface CalendarEntry extends SourceEntry {
  readonly layer: string;
  readonly href?: string;
  readonly through?: LocalDate;
  readonly status?: EventRow['status'];
}

const companyLayer = { key: 'intranet.events', labelKey: 'huvela.intranet.events.layers.events' };

export const eventsCalendar = defineQuery('intranet.eventsCalendar', async (ctx, input: Partial<EventWindow> & { layers?: readonly string[] }) => {
  const today = intranetToday(ctx);
  const from = input.from ?? LocalDate.parse(`${today.slice(0, 7)}-01`);
  const to = input.to ?? LocalDate.addDays(LocalDate.addMonths(from, 1), -1);
  if (LocalDate.daysBetween(from, to) < 0 || LocalDate.daysBetween(from, to) > 62) throw refuseEvent('invalid_input', 'invalid_window');
  const sources = eventSources();
  const layers = [companyLayer, ...sources.map(({ key, labelKey }) => ({ key, labelKey }))];
  const items: CalendarEntry[] = [];
  const reader = await readerOf(ctx);
  const publishSpaces: { id: Id; name: string; company: boolean }[] = [];
  if (ctx.can(INTRANET_VIEW) && reader.viewer.stage === 'worker') {
    const spaces = await openSpaces(ctx, reader);
    for (const space of spaces.values()) {
      if (await canCreateIn(ctx, space, reader)) publishSpaces.push({ id: space.id, name: space.name, company: space.kind === 'company' });
    }
    if (!input.layers || input.layers.includes(companyLayer.key)) {
      // Civil dates use the event's zone; widen the SQL bounds and apply the exact window below.
      const rows = await ctx.tx.select({ row: intranetEvent, publication: intranetPublication }).from(intranetEvent)
        .innerJoin(intranetPublication, and(eq(intranetEvent.publicationId, intranetPublication.id), eq(intranetPublication.organizationId, intranetEvent.organizationId)))
        .where(and(await visibleTo(ctx, reader, { spaces }), lt(intranetEvent.startsAt, Instant.startOfDay(LocalDate.addDays(to, 2), TimeZone.utc)), gt(intranetEvent.endsAt, Instant.startOfDay(LocalDate.addDays(from, -1), TimeZone.utc))));
      const versionIds = rows.flatMap(({ publication }) => publication.publishedVersionId ? [publication.publishedVersionId] : []);
      const variants = await variantsOf(ctx, versionIds);
      for (const { row, publication } of rows) {
        const dates = datesOf(row);
        const through = Instant.inZone(Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(row.endsAt) - 1), TimeZone.parse(row.zone)).date;
        if (dates.from > to || through < from || !await seesEvent(ctx, reader, publication)) continue;
        const variant = publication.publishedVersionId ? variants.get(publication.publishedVersionId)?.[0] : null;
        if (variant) items.push({ id: publication.id, layer: companyLayer.key, date: dates.from, through, title: variant.title, href: eventPage(publication.id), status: row.status });
      }
    }
    for (const source of sources) {
      if (input.layers && !input.layers.includes(source.key)) continue;
      const entries = await source.entries(ctx, { from, to });
      items.push(...entries.filter(({ date }) => date >= from && date <= to).map(entry => ({ ...entry, layer: source.key })));
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.layer.localeCompare(b.layer) || a.id.localeCompare(b.id));
  return { from, to, items, layers, publishSpaces, canInviteAudience: ctx.can(MANAGE) && ctx.can('huvela.audiences.use') };
});

const icsText = (value: string) => value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
const icsInstant = (value: string) => value.replace(/[-:]|\.\d{3}/g, '');

export const eventCalendarFile = defineQuery('intranet.eventCalendarFile', async (ctx, input: { id: Id }) => {
  const { row, publication } = await visibleEvent(ctx, input.id);
  const variant = publication.publishedVersionId ? (await variantsOf(ctx, [publication.publishedVersionId])).get(publication.publishedVersionId)?.[0] : null;
  if (!variant) throw notFound('publication');
  const dates = datesOf(row);
  const timing = row.allDay
    ? [`DTSTART;VALUE=DATE:${dates.from.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${dates.to.replaceAll('-', '')}`]
    : [`DTSTART:${icsInstant(row.startsAt)}`, `DTEND:${icsInstant(row.endsAt)}`];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Imans//Huvela//EN', 'BEGIN:VEVENT',
    `UID:${publication.id}@huvela`, `DTSTAMP:${icsInstant(publication.publishedAt!)}`, `SEQUENCE:${row.version - 1}`, ...timing,
    `SUMMARY:${icsText(variant.title)}`, `DESCRIPTION:${icsText(variant.bodyText)}`,
    ...(row.place ? [`LOCATION:${icsText(row.place)}`] : []), ...(row.link ? [`URL:${new URL(row.link).href}`] : []),
    ...(row.status === 'cancelled' ? ['STATUS:CANCELLED'] : ['STATUS:CONFIRMED']), 'END:VEVENT', 'END:VCALENDAR'];
  // RFC 5545 folds at octet boundaries; never split a Unicode code point.
  return `${lines.map((line) => {
    let length = 0;
    let folded = '';
    for (const character of line) {
      const width = Buffer.byteLength(character);
      if (length + width > 75) {
        folded += '\r\n ';
        length = 1;
      }
      folded += character;
      length += width;
    }
    return folded;
  }).join('\r\n')}\r\n`;
});
