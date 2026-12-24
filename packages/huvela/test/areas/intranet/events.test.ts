import { expect, it } from 'vitest';
import { cancelEvent, event, eventCalendarFile, eventsCalendar, markEventHeld, postponeEvent, respondToEvent, saveEvent } from '../../../server/areas/intranet';
import { registerCelebrationDirectory } from '../../../server/areas/recognition/ports';
import { addCalendarDay } from '../../../server/kernel/calendar';
import { myNotifications } from '../../../server/kernel/notifications';
import { manualClock, Instant } from '../../../server/kernel/time';
import eventRoute from '../../../server/api/huvela/ui/intranet/events/[id].get';
import { describeAccessCases, expectAuditEvent, linkFor } from '../../support';
import { day, world, VIEW } from './world';

const base = {
  title: 'Encontro', bodyHtml: '<p>Encontro da equipe</p>', place: 'Auditório',
  timing: { zone: 'America/Sao_Paulo', startsAt: '2026-12-04T17:00:00Z', endsAt: '2026-12-04T18:00:00Z' },
} as const;

async function setup() {
  const clock = manualClock(Instant.parse('2026-11-16T13:00:00Z'));
  const w = await world({ clock });
  const host = await w.t.asUser({ id: 'events-host', name: 'Events host' }, { permissions: [VIEW, 'huvela.intranet.events_manage'] });
  await linkFor(w.t, host, w.t.people.addRelationship({ name: 'Events host', legalEntityId: w.first, start: day('2024-01-01') }).personId);
  return { ...w, host, clock };
}

it('allocates the last seat once and promotes the earliest waiting response privately', async () => {
  const w = await setup();
  const ana = await w.user('ana');
  const bia = await w.user('bia');
  const caio = await w.user('caio');
  const saved = await saveEvent(w.host.ctx, { ...base, rsvp: 'open', capacity: 1, photographyNotice: 'Haverá fotos.' });
  const id = saved.id;
  await expectAuditEvent(w.t, { action: 'intranet.event.responded', subject: { kind: 'intranet_publication', id } },
    () => respondToEvent(ana.ctx, { id, response: 'going' }));
  expect(await respondToEvent(bia.ctx, { id, response: 'going', prefersNoPhoto: true })).toMatchObject({ state: 'waitlisted' });
  expect(await event(bia.ctx, { id })).toMatchObject({ counts: { going: 1, waitlisted: 1 }, responses: null });
  await respondToEvent(caio.ctx, { id, response: 'going' });
  await respondToEvent(ana.ctx, { id, response: 'not_going' });
  expect(await event(bia.ctx, { id })).toMatchObject({ myResponse: 'going', counts: { going: 1, waitlisted: 1 } });
  expect(await event(caio.ctx, { id })).toMatchObject({ myResponse: 'waitlisted' });
  expect((await event(w.host.ctx, { id })).responses).toContainEqual(expect.objectContaining({ personId: w.people.bia.personId, prefersNoPhoto: true }));
});

it('edits this and following occurrences without touching the first occurrence or moving any response', async () => {
  const w = await setup();
  const ana = await w.user('ana');
  const input = { ...base, rsvp: 'open' as const };
  const { occurrenceIds: [first, second, third] } = await saveEvent(w.host.ctx, { ...input, series: { frequency: 'weekly', until: '2026-12-18' } });
  await respondToEvent(ana.ctx, { id: second!, response: 'going' });
  const secondTiming = { ...base.timing, startsAt: '2026-12-11T17:00:00Z', endsAt: '2026-12-11T18:00:00Z' };
  await saveEvent(w.host.ctx, { ...input, id: second!, title: 'Novo título', timing: secondTiming, scope: 'following' }, { expectedVersion: 1 });
  expect(await event(ana.ctx, { id: first! })).toMatchObject({ title: 'Encontro', myResponse: null });
  expect(await event(ana.ctx, { id: second! })).toMatchObject({ title: 'Novo título', myResponse: 'going' });
  expect(await event(ana.ctx, { id: third! })).toMatchObject({ title: 'Novo título', myResponse: null, startsAt: '2026-12-18T17:00:00.000Z' });
  await expect(cancelEvent(w.host.ctx, { id: second! }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expect(saveEvent(w.host.ctx, { ...input, series: { frequency: 'daily', until: '2027-05-01' } })).rejects.toMatchObject({ details: { rule: 'series_limit' } });
  w.clock.set(Instant.parse('2026-12-05T13:00:00Z'));
  expect(await markEventHeld(w.host.ctx, { id: first! })).toMatchObject({ status: 'held' });
});

it('keeps cancellation visible, notifies on both changes, and closes the response', async () => {
  const w = await setup();
  const ana = await w.user('ana');
  const bia = await w.user('bia');
  const { id } = await saveEvent(w.host.ctx, { ...base, rsvp: 'invite', invitees: [w.people.ana.personId] });
  await expect(respondToEvent(bia.ctx, { id, response: 'going' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'cannot_respond' } });
  await respondToEvent(ana.ctx, { id, response: 'going' });
  await expectAuditEvent(w.t, { action: 'intranet.event.postponed', subject: { kind: 'intranet_publication', id } }, () => postponeEvent(w.host.ctx, { id, timing: { zone: base.timing.zone, from: '2026-12-08', to: '2026-12-09' } }));
  expect(await event(ana.ctx, { id })).toMatchObject({ status: 'postponed', myResponse: 'going' });
  await cancelEvent(w.host.ctx, { id });
  expect(await event(ana.ctx, { id })).toMatchObject({ status: 'cancelled', myResponse: 'cancelled', canRespond: false });
  expect(await eventCalendarFile(ana.ctx, { id })).toContain('DTSTART;VALUE=DATE:20261208\r\nDTEND;VALUE=DATE:20261209');
  expect(await eventCalendarFile(ana.ctx, { id })).toContain('STATUS:CANCELLED');
  expect((await myNotifications(ana.ctx, {})).items.filter(notice => notice.type === 'intranet.event_changed')).toHaveLength(2);
  expect((await myNotifications(bia.ctx, {})).items).toEqual([]);
});

it('reads three registered layers and does not widen recognition’s audience', async () => {
  const w = await setup();
  const permission = 'huvela.recognition.use';
  const ana = await w.user('ana', [VIEW, permission]);
  const bia = await w.user('bia', [VIEW, permission]);
  const restore = registerCelebrationDirectory({
    async listed(_ctx, { personIds }) {
      return new Map(personIds.map(personId => [personId, { birthday: personId === w.people.ana.personId ? { month: 12, day: 4 } : null }]));
    },
  });
  try {
    const { id } = await saveEvent(w.host.ctx, base);
    // The test world uses fake Establishment ids. Give Ana a second, known Legal Entity calendar.
    w.t.people.addRelationship({ personId: w.people.ana.personId, name: 'Ana Prado', legalEntityId: w.first, start: day('2024-01-01') });
    await addCalendarDay(w.t.ctx, { legalEntityId: w.first, date: day('2026-12-04'), kind: 'public_holiday', label: 'Feriado local' });
    const window = { from: day('2026-12-01'), to: day('2026-12-08') };
    const result = await eventsCalendar(ana.ctx, window);
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id, layer: 'intranet.events' }),
      expect.objectContaining({ title: 'Feriado local', layer: 'calendar.holidays' }),
      expect.objectContaining({ title: 'Ana Prado', layer: 'recognition.celebrations' }),
    ]));
    expect((await eventsCalendar(bia.ctx, { ...window, layers: ['recognition.celebrations'] })).items).toEqual([]);
    expect((await eventsCalendar(ana.ctx, { ...window, layers: ['intranet.events'] })).items.map(item => item.id)).toEqual([id]);
    await expect(event((await w.user('leaver')).ctx, { id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(event((await w.user('starter')).ctx, { id })).rejects.toMatchObject({ code: 'not_found' });
  }
  finally {
    restore();
  }
});

describeAccessCases({ name: 'GET intranet/events/[id]', route: eventRoute, arrange: async () => ({ params: { id: '10000000-0000-4000-8000-000000000001' } }) });
