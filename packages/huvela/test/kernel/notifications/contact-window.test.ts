/**
 * The Contact Window, urgent types and batching through the notifications entry point (ADR 0145):
 * the window from a fake working-window port, from an Establishment's setting and from the pack's
 * default; the union over two relationships; an Establishment without a single window; the
 * Organization relaxing it where the pack lets it; what `emit` records for an urgent and a
 * non-urgent type; two events with one batch key making one row with a count; a type made urgent at
 * runtime refused; the settings with their audit, refusals and routes; the demo share.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { registerPortImplementation } from '../../../server/kernel/country';
import { defineCountryPack, implementPort } from '../../../server/kernel/country/ports';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import {
  type EmitInput, type NotificationType, type WorkingWindowPort, contactWindow, contactWindowPort, contactWindowSettings, defineNotificationType, emit,
  markNotificationsRead, myNotifications, registerNotificationType, registerWorkingWindowPort, setContactWindowRelaxed, setEstablishmentContactWindow,
} from '../../../server/kernel/notifications';
import { demo } from '../../../server/kernel/notifications/demo';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import settingsRoute from '../../../server/api/huvela/ui/notifications/contact-window.get';
import establishmentRoute from '../../../server/api/huvela/ui/notifications/contact-window/establishment.post';
import { type TestContext, createTestContext, expectAuditEvent, linkFor, recordTestAuditEvent, testSubjectKind } from '../../support';

const at = (text: string) => Instant.parse(text);
const time = (text: string) => LocalTime.parse(text);
const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('notifications-test:contact-window');
const START = day('2024-01-02');

// 2026-11-16 is a Monday. São Paulo is UTC-3 and Manaus UTC-4 all year.
const MONDAY_10_SAO_PAULO = at('2026-11-16T13:00:00Z');
const MONDAY_20_SAO_PAULO = at('2026-11-16T23:00:00Z');
const TUESDAY_08_SAO_PAULO = at('2026-11-17T11:00:00Z');
const SATURDAY_09_SAO_PAULO = at('2026-11-21T12:00:00Z');
const NEXT_MONDAY_08_SAO_PAULO = at('2026-11-23T11:00:00Z');

const newsArrived = defineNotificationType({
  key: 'notifications-test.news_arrived',
  labelKey: 'huvela.notifications-test.news.label',
  titleKey: 'huvela.notifications-test.news.title',
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
});

const safetyAlert = defineNotificationType({
  key: 'notifications-test.safety_alert',
  labelKey: 'huvela.notifications-test.alert.label',
  titleKey: 'huvela.notifications-test.alert.title',
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  urgent: true,
});

const commented = defineNotificationType({
  key: 'notifications-test.commented',
  labelKey: 'huvela.notifications-test.commented.label',
  titleKey: 'huvela.notifications-test.commented.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { publication: null, author: 'directory' },
  batchKey: ({ publication }) => String(publication),
});

beforeAll(() => {
  for (const type of [newsArrived, safetyAlert, commented]) registerNotificationType(type as NotificationType);
});

const undos: (() => void)[] = [];
afterEach(() => {
  for (const undo of undos.splice(0)) undo();
});

/** Runs `work` inside a command, as an area's command emits. */
const inCommand = defineCommand('notifications-test.act', async (ctx, work: (ctx: CommandContext) => Promise<unknown>) => {
  await recordTestAuditEvent(ctx);
  return work(ctx);
});

async function send(t: TestContext, input: Omit<EmitInput, 'type'> & { type: NotificationType<string> }): Promise<readonly Id[]> {
  const result = await inCommand(t.ctx, ctx => emit(ctx, input as EmitInput)) as { ids: readonly Id[] };
  return result.ids;
}

const subject = (key = 'subject') => ({ kind: testSubjectKind, id: deterministicId('notifications-test', key) });

/** A Brazilian Legal Entity with an office in São Paulo and a plant in Manaus. */
async function structure(t: TestContext) {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Janela Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const saoPaulo = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Escritório São Paulo', subdivision: 'SP',
  });
  const manaus = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 2), openedOn: day('2020-01-01'), name: 'Fábrica Manaus', subdivision: 'AM',
    timeZone: TimeZone.parse('America/Manaus'),
  });
  return { entity, saoPaulo, manaus };
}

async function arranged() {
  const t = await createTestContext({ permissions: 'all' });
  const places = await structure(t);
  const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: places.entity.id, establishmentId: places.saoPaulo.id, start: START });
  return { t, ...places, worker };
}

const weekdaysFrom = (from: string, to: string) => ([1, 2, 3, 4, 5] as const).map(weekday => ({ day: weekday, from: time(from), to: time(to) }));

describe('the Contact Window', () => {
  it('falls back to the pack\'s default, weekdays 08:00 to 18:00 in the relationship\'s zone', async () => {
    const { t, worker } = await arranged();
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_10_SAO_PAULO })).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_20_SAO_PAULO })).toEqual({ open: false, nextOpensAt: TUESDAY_08_SAO_PAULO, source: 'pack_default' });
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: SATURDAY_09_SAO_PAULO })).toEqual({ open: false, nextOpensAt: NEXT_MONDAY_08_SAO_PAULO, source: 'pack_default' });
  });

  it('takes an Establishment\'s setting, in the Establishment\'s zone', async () => {
    const { t, entity, manaus } = await arranged();
    const plant = t.people.addRelationship({ name: 'Paula Plant', legalEntityId: entity.id, establishmentId: manaus.id, start: START });
    await setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'window', window: [...weekdaysFrom('06:00:00', '14:00:00'), { day: 6, from: time('06:00:00'), to: time('10:00:00') }] });
    // Saturday 07:00 in Manaus is 11:00 UTC; the next opening after Saturday 10:00 is Monday 06:00 there.
    expect(await contactWindow(t.ctx, { personId: plant.personId, at: at('2026-11-21T11:00:00Z') })).toEqual({ open: true, nextOpensAt: null, source: 'establishment' });
    expect(await contactWindow(t.ctx, { personId: plant.personId, at: at('2026-11-21T15:00:00Z') })).toEqual({ open: false, nextOpensAt: at('2026-11-23T10:00:00Z'), source: 'establishment' });
  });

  it('takes the Work Schedule from the working-window port before anything else', async () => {
    const { t, worker } = await arranged();
    const asked: string[] = [];
    // A night shift from Sunday 22:00 to Monday 06:00 in São Paulo, and nothing known on other days.
    const port: WorkingWindowPort = {
      workingWindow: async (_ctx, input) => {
        asked.push(input.day);
        return input.day === '2026-11-15' ? [{ relationshipId: worker.relationshipId, windows: [{ from: at('2026-11-16T01:00:00Z'), to: at('2026-11-16T09:00:00Z') }] }] : [];
      },
    };
    undos.push(registerWorkingWindowPort(port));
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: at('2026-11-16T02:00:00Z') })).toEqual({ open: true, nextOpensAt: null, source: 'work_schedule' });
    expect(asked).toContain('2026-11-15');
    // A day the schedule says nothing about falls back for that relationship.
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_10_SAO_PAULO })).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
  });

  it('is the union of the windows of a person\'s two relationships', async () => {
    const { t, entity, manaus, worker } = await arranged();
    await setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'window', window: [{ day: 6, from: time('08:00:00'), to: time('12:00:00') }] });
    t.people.addRelationship({ personId: worker.personId, legalEntityId: entity.id, establishmentId: manaus.id, start: START });
    // Saturday 09:00 in Manaus (13:00 UTC): open through the second relationship only.
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: at('2026-11-21T13:00:00Z') })).toEqual({ open: true, nextOpensAt: null, source: 'establishment' });
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_10_SAO_PAULO })).toEqual({ open: true, nextOpensAt: null, source: 'pack_default' });
    // Saturday 09:00 in São Paulo is 08:00 in Manaus: the plant opens now, before the office's Monday.
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: at('2026-11-21T11:30:00Z') })).toEqual({ open: false, nextOpensAt: at('2026-11-21T12:00:00Z'), source: 'establishment' });
  });

  it('is withheld, with no opening, for an Establishment without a single window until a schedule is known', async () => {
    const { t, entity, manaus } = await arranged();
    const shift = t.people.addRelationship({ name: 'Sara Shift', legalEntityId: entity.id, establishmentId: manaus.id, start: START });
    await setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'no_single_window' });
    expect(await contactWindow(t.ctx, { personId: shift.personId, at: MONDAY_10_SAO_PAULO })).toEqual({ open: false, nextOpensAt: null, source: 'no_single_window' });
    undos.push(registerWorkingWindowPort({
      workingWindow: async (_ctx, input) => (input.day === '2026-11-16' ? [{ relationshipId: shift.relationshipId, windows: [{ from: at('2026-11-16T18:00:00Z'), to: at('2026-11-17T02:00:00Z') }] }] : []),
    }));
    expect(await contactWindow(t.ctx, { personId: shift.personId, at: MONDAY_10_SAO_PAULO })).toEqual({ open: false, nextOpensAt: at('2026-11-16T18:00:00Z'), source: 'work_schedule' });
  });

  it('has nothing to respect for a person with no relationship in force', async () => {
    const { t } = await arranged();
    const visitor = t.people.addPerson({ name: 'Vera Visitor' });
    expect(await contactWindow(t.ctx, { personId: visitor, at: MONDAY_20_SAO_PAULO })).toEqual({ open: true, nextOpensAt: null, source: 'none' });
  });

  it('is relaxed by the Organization only where every relationship\'s pack lets it', async () => {
    const { t, worker } = await arranged();
    const relaxed = await setContactWindowRelaxed(t.ctx, { relaxed: true });
    expect(relaxed).toEqual({ relaxed: true, version: 1 });
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_20_SAO_PAULO })).toEqual({ open: true, nextOpensAt: null, source: 'relaxed' });
    // A pack that does not let it (as Portugal's will, art. 199-A): the window stays.
    const strict = defineCountryPack({ code: 'strict', countries: ['PT'], release: '2026.1.1', labelKey: 'huvela.notifications-test.strict' });
    const fromLisbon = await createLegalEntity(t.ctx, { country: 'PT', taxId: '500000001', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon') });
    const lisbon = await createEstablishment(t.ctx, { legalEntityId: fromLisbon.id, registrationNumber: '500000001', openedOn: day('2020-01-01'), name: 'Escritório Lisboa', subdivision: 'Lisboa' });
    undos.push(registerPortImplementation(implementPort(strict, contactWindowPort, {
      policy: () => ({ defaultWindow: weekdaysFrom('09:00:00', '18:00:00'), relaxable: false, urgentMayBreak: false, source: 'test' }),
    })));
    t.people.addRelationship({ personId: worker.personId, legalEntityId: fromLisbon.id, establishmentId: lisbon.id, start: START });
    // Monday 23:00 UTC is 23:00 in Lisbon and 20:00 in São Paulo: both closed.
    expect(await contactWindow(t.ctx, { personId: worker.personId, at: MONDAY_20_SAO_PAULO })).toEqual({ open: false, nextOpensAt: at('2026-11-17T09:00:00Z'), source: 'pack_default' });
  });
});

describe('what emit records for the external channels', () => {
  async function recipient() {
    const { t, worker } = await arranged();
    const person = await t.asUser({ id: 'wesley' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, person, worker.personId);
    return { t, worker, person };
  }

  it('holds a non-urgent type outside the window until it opens, and lets an urgent one break it', async () => {
    const { t, worker, person } = await recipient();
    await send(t, { type: newsArrived as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('news'), occurredAt: MONDAY_20_SAO_PAULO });
    await send(t, { type: safetyAlert as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('alert'), occurredAt: MONDAY_20_SAO_PAULO });
    const { items } = await myNotifications(person.ctx, {});
    expect(items.find(item => item.type === newsArrived.key)).toMatchObject({ contact: { decision: 'held', from: TUESDAY_08_SAO_PAULO }, deliveries: [{ channel: 'email', state: 'pending' }] });
    expect(items.find(item => item.type === safetyAlert.key)).toMatchObject({ contact: { decision: 'urgent', from: null } });
  });

  it('records the window open inside it, and nothing for a type with no external channel', async () => {
    const { t, worker, person } = await recipient();
    await send(t, { type: newsArrived as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('news'), occurredAt: MONDAY_10_SAO_PAULO });
    await send(t, { type: commented as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('post'), params: { publication: 'p-1', author: 'Ana' }, occurredAt: MONDAY_20_SAO_PAULO });
    const { items } = await myNotifications(person.ctx, {});
    expect(items.find(item => item.type === newsArrived.key)).toMatchObject({ contact: { decision: 'open', from: null } });
    expect(items.find(item => item.type === commented.key)).toMatchObject({ contact: null });
  });

  it('lets an urgent type break the window only where the pack does not refuse', async () => {
    const { t, worker, person } = await recipient();
    const fromLisbon = await createLegalEntity(t.ctx, { country: 'PT', taxId: '500000001', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon') });
    const strict = defineCountryPack({ code: 'strict', countries: ['PT'], release: '2026.1.1', labelKey: 'huvela.notifications-test.strict' });
    undos.push(registerPortImplementation(implementPort(strict, contactWindowPort, {
      policy: () => ({ defaultWindow: weekdaysFrom('09:00:00', '18:00:00'), relaxable: false, urgentMayBreak: false, source: 'test' }),
    })));
    t.people.addRelationship({ personId: worker.personId, legalEntityId: fromLisbon.id, start: START });
    await send(t, { type: safetyAlert as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('alert'), occurredAt: MONDAY_20_SAO_PAULO });
    expect((await myNotifications(person.ctx, {})).items[0]).toMatchObject({ contact: { decision: 'held', from: at('2026-11-17T09:00:00Z') } });
  });

  it('marks a relaxed Organization\'s rows as relaxed', async () => {
    const { t, worker, person } = await recipient();
    await setContactWindowRelaxed(t.ctx, { relaxed: true });
    await send(t, { type: newsArrived as NotificationType, recipients: [{ personId: worker.personId }], subject: subject('news'), occurredAt: MONDAY_20_SAO_PAULO });
    expect((await myNotifications(person.ctx, {})).items[0]).toMatchObject({ contact: { decision: 'relaxed', from: null } });
  });
});

describe('urgent types', () => {
  it('are declared in code only: a copy made urgent at runtime is refused', () => {
    expect(() => registerNotificationType({ ...newsArrived, urgent: true } as NotificationType)).toThrow(TypeError);
    expect(() => {
      (newsArrived as { urgent?: true }).urgent = true;
    }).toThrow(TypeError);
    expect(newsArrived.urgent).toBeUndefined();
    expect(() => defineNotificationType({
      key: 'notifications-test.half_urgent', labelKey: 'huvela.x.label', titleKey: 'huvela.x.title', channels: ['in_app'], mandatory: false, sensitivity: 'normal', urgent: false as never,
    })).toThrow(TypeError);
  });
});

describe('batching', () => {
  async function recipient() {
    const t = await createTestContext();
    const ana = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
    const comment = (event: string, publication: string, author: string, occurredAt: Instant) => send(t, {
      type: commented as NotificationType, recipients: [{ userId: 'ana' }], subject: subject(publication), params: { publication, author }, key: event, occurredAt,
    });
    return { t, ana, comment };
  }

  it('makes two events with one batch key one row with a count, the latest event\'s parameters on top', async () => {
    const { ana, comment } = await recipient();
    const [first] = await comment('event-1', 'p-1', 'Bruno', at('2026-11-16T10:00:00Z'));
    const [second] = await comment('event-2', 'p-1', 'Carla', at('2026-11-16T11:00:00Z'));
    expect(second).toBe(first);
    const { items, unread } = await myNotifications(ana.ctx, {});
    expect(unread).toBe(1);
    expect(items).toEqual([expect.objectContaining({ id: first, count: 2, params: { publication: 'p-1', author: 'Carla' }, occurredAt: at('2026-11-16T11:00:00Z') })]);
  });

  it('counts an emitter key once, keeps other keys apart, and starts a new row once read', async () => {
    const { ana, comment } = await recipient();
    await comment('event-1', 'p-1', 'Bruno', at('2026-11-16T10:00:00Z'));
    expect(await comment('event-1', 'p-1', 'Bruno', at('2026-11-16T10:00:00Z'))).toEqual([]);
    await comment('event-2', 'p-2', 'Carla', at('2026-11-16T10:30:00Z'));
    expect((await myNotifications(ana.ctx, {})).items.map(item => [item.params.publication, item.count])).toEqual([['p-2', 1], ['p-1', 1]]);
    await markNotificationsRead(ana.ctx, {});
    await comment('event-3', 'p-1', 'Davi', at('2026-11-16T12:00:00Z'));
    expect((await myNotifications(ana.ctx, {})).items.map(item => [item.params.publication, item.count, item.read])).toEqual([['p-1', 1, false], ['p-2', 1, true], ['p-1', 1, true]]);
  });
});

describe('the settings', () => {
  it('list every active Establishment with its setting, the pack\'s default and whether relaxing applies', async () => {
    const { t, manaus, saoPaulo } = await arranged();
    await setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'no_single_window' });
    const view = await contactWindowSettings(t.ctx, {});
    expect(view).toMatchObject({ relaxed: false, version: 0 });
    expect(view.establishments.find(item => item.establishmentId === manaus.id)).toMatchObject({ name: 'Fábrica Manaus', setting: 'no_single_window', window: null, relaxable: true, version: 1, timeZone: 'America/Manaus' });
    expect(view.establishments.find(item => item.establishmentId === saoPaulo.id)).toMatchObject({ setting: 'default', window: null, version: 0, defaultWindow: weekdaysFrom('08:00:00', '18:00:00') });
  });

  it('are audited, versioned, and return to the default', async () => {
    const { t, manaus } = await arranged();
    const saved = await expectAuditEvent(t, { action: 'notifications.establishment_window.changed' }, () => setEstablishmentContactWindow(t.ctx, {
      establishmentId: manaus.id, setting: 'window', window: weekdaysFrom('07:00:00', '17:00:00'),
    }));
    expect(saved).toMatchObject({ setting: 'window', version: 1, window: weekdaysFrom('07:00:00', '17:00:00') });
    const reset = await expectAuditEvent(t, { action: 'notifications.establishment_window.reset' }, () => setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'default' }));
    expect(reset).toMatchObject({ setting: 'default', version: 0, window: null });
    await expectAuditEvent(t, { action: 'notifications.contact_policy.changed', changed: [{ field: 'notification_contact_policy.relaxed', from: false, to: true }] }, () => setContactWindowRelaxed(t.ctx, { relaxed: true }));
  });

  it('refuse a window that ends before it starts, an unknown Establishment and a stale version', async () => {
    const { t, manaus } = await arranged();
    await expect(setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'window', window: [{ day: 1, from: time('18:00:00'), to: time('08:00:00') }] }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.notifications.errors.window_span' });
    await expect(setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'window', window: [] }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.notifications.errors.window_empty' });
    await expect(setEstablishmentContactWindow(t.ctx, { establishmentId: deterministicId('notifications-test', 'nowhere'), setting: 'no_single_window' }))
      .rejects.toMatchObject({ code: 'not_found' });
    await setEstablishmentContactWindow(t.ctx, { establishmentId: manaus.id, setting: 'no_single_window' });
    const stale = await t.request(establishmentRoute, { method: 'POST', body: { establishmentId: manaus.id, setting: 'default' }, headers: { 'if-match': '0' } });
    expect(stale.status).toBe(409);
  });

  it('are open through their routes only with huvela.notifications.manage', async () => {
    const { t, manaus } = await arranged();
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.self.use'] });
    expect((await outsider.request(settingsRoute)).status).toBe(403);
    expect((await outsider.request(establishmentRoute, { method: 'POST', body: { establishmentId: manaus.id, setting: 'no_single_window' } })).status).toBe(403);
    const manager = await t.asUser({ id: 'manager' }, { permissions: ['huvela.notifications.manage'] });
    expect((await manager.request(settingsRoute)).status).toBe(200);
    const saved = await manager.request<{ setting: string }>(establishmentRoute, {
      method: 'POST', body: { establishmentId: manaus.id, setting: 'window', window: [{ day: 6, from: '08:00:00', to: '12:00:00' }] }, headers: { 'if-match': '0' },
    });
    expect(saved).toMatchObject({ status: 200, body: { setting: 'window' } });
  });
});

describe('the demo share', () => {
  it('declares the Manaus plant without a single window and gives the Curitiba warehouse its hours', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo: accessDemo }, { module: 'notifications', demo }] });
    const view = await contactWindowSettings(t.ctx, {});
    expect(view.establishments.map(item => item.setting).sort()).toEqual(['default', 'default', 'no_single_window', 'window']);
  });
});
