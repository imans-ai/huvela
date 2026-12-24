/**
 * The intranet's device paths through its entry point, with device principals of the `devices`
 * kernel's test seam (ADR 0142 as amended, ADR 0173): the two Device Capabilities; a worker
 * confirming at an enrolled kiosk with their PIN (method `kiosk`, the Device, the implied open,
 * looking records nothing); a person not addressed, a wrong PIN and anyone but the kiosk refused;
 * "kiosk only" on the Follow-up List; a Notice Screen that shows the common-area announcements of
 * its Audience, receives no personal data and cannot confirm; revocation of the Device ending both;
 * typed errors; audit events; and the routes' access cases.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compose } from '../../../server/composition';
import {
  NOTICE_SCREEN_CAPABILITY, READ_CONFIRMATION_CAPABILITY, WARNING_CODES, announcementDraft, checkPublication, confirmReading, confirmations, enrolNoticeScreen, kioskConfirmations,
  printableNotice, publication, publish, saveAnnouncement, saveIssuer, screenFeed, submitForReview,
} from '../../../server/areas/intranet';
import { intranetAnnouncementOpen, intranetReadConfirmation, intranetReadershipCounter } from '../../../server/areas/intranet/announcements/schema';
import { intranetNoticeScreen } from '../../../server/areas/intranet/screens/schema';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { deviceCapabilityList, enrolDevice, identify, issuePinCode, registerWorkerDirectory, revokeDevice, setPin } from '../../../server/kernel/devices';
import type { Id } from '../../../server/kernel/ids';
import { createEstablishment, getLegalEntity } from '../../../server/kernel/structure';
import { Instant, manualClock } from '../../../server/kernel/time';
import kioskListRoute from '../../../server/api/huvela/ui/intranet/kiosk/confirmations/index.post';
import kioskConfirmRoute from '../../../server/api/huvela/ui/intranet/kiosk/confirmations/[publicationId]/confirm.post';
import screenRoute from '../../../server/api/huvela/ui/intranet/screen.get';
import enrolRoute from '../../../server/api/huvela/ui/intranet/screens/index.post';
import { type TestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { SAO_PAULO, type World, announcement, day, grantProfile, world } from './world';

/** Monday 16 November 2026, 10:00 in São Paulo. */
const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const ALL_WARNINGS = [...WARNING_CODES];
const PIN = '480715';

/** Registration Numbers the fake Worker Directory answers, per Legal Entity. */
const directory = new Map<string, { personId: Id; relationshipId: Id }>();
const restore: (() => void)[] = [];

beforeAll(() => {
  compose();
  restore.push(registerWorkerDirectory({
    find: async (_ctx, input) => directory.get(`${input.legalEntityId}:${input.identifier}`) ?? null,
  }));
});

afterAll(() => {
  for (const undo of restore.reverse()) undo();
});

let numbers = 0;

/** A real Establishment of the first Legal Entity (a Device is enrolled for one in use). */
async function siteOf(t: TestContext, legalEntityId: Id) {
  const entity = await getLegalEntity(t.ctx, { id: legalEntityId });
  return createEstablishment(t.ctx, {
    legalEntityId, registrationNumber: entity.taxId, headOffice: true, openedOn: day('2020-01-01'), name: 'Fábrica Setúbal', subdivision: 'Lisboa',
  });
}

/**
 * The plant: eight operators at a real Establishment, six who sign in, `nobody` with neither a
 * sign-in nor a PIN, `kiosk` with a PIN and no sign-in; HR who hands over PIN codes; a kiosk
 * enrolled for the Read Confirmation; and a confirmation-required, common-area safety rule
 * addressed to the plant.
 */
async function plant() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await grantProfile(w.t, w.comms, 'intranet.communicator', [w.first]);
  const site = await siteOf(w.t, w.first);
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  const names = ['Abel', 'Bruna', 'Celso', 'Dora', 'Elias', 'Fabi', 'Gael', 'Helô'];
  const operators = names.map(name => w.t.people.addRelationship({ name: `${name} Operador`, legalEntityId: w.first, start: day('2023-01-01'), establishmentId: site.id }));
  const readers: TestContext[] = [];
  for (const [index, operator] of operators.slice(0, 6).entries()) {
    const context = await w.t.asUser({ id: `user-op${index}`, name: `op${index}` }, { permissions: ['huvela.intranet.view', 'huvela.self.use'] });
    await linkFor(w.t, context, operator.personId);
    readers.push(context);
  }
  const nobody = operators[6]!;
  const kioskWorker = operators[7]!;
  numbers += 1;
  const numberOf = (person: { personId: Id; relationshipId: Id }, legalEntityId: Id, suffix: string) => {
    const number = `RN${numbers}${suffix}`;
    directory.set(`${legalEntityId}:${number}`, person);
    return number;
  };
  const kioskNumber = numberOf(kioskWorker, w.first, '07');
  const hr = await w.t.asUser({ id: 'user-hr', name: 'hr' }, { permissions: ['huvela.devices.manage'] });
  await grantFor(w.t, hr, { capabilities: ['huvela.devices.manage'], dataClasses: ['directory'] });
  const enrolled = await enrolDevice(w.t.ctx, { name: 'Quiosque da portaria', establishmentId: site.id, kind: 'kiosk', capabilities: [READ_CONFIRMATION_CAPABILITY] });
  const kiosk = await w.t.asMachine({ id: `device:${enrolled.device.id}`, label: enrolled.device.name });
  const { code } = await issuePinCode(hr.ctx, { personId: kioskWorker.personId });
  expect((await setPin(kiosk.ctx, { code: kioskNumber, oneTimeCode: code, pin: PIN })).outcome).toBe('identified');
  return { ...w, clock, site, entity, operators, readers, nobody, kioskWorker, kioskNumber, numberOf, hr, kiosk, kioskDevice: enrolled.device };
}

type Plant = Awaited<ReturnType<typeof plant>>;

async function approve(w: World, id: Id) {
  const draft = await announcementDraft(w.comms.ctx, { id });
  const status = await caseState(w.reviewer.ctx, { caseId: draft.review!.caseId });
  return decideCase(w.reviewer.ctx, { caseId: draft.review!.caseId, outcome: 'approved' }, { expectedVersion: status!.version });
}

/** An announcement of the plant's Legal Entity, reviewed when it must be, and published. */
async function announce(w: Plant, input: {
  readonly title: string;
  readonly establishmentId?: Id;
  readonly confirmation?: boolean;
  readonly commonArea?: boolean;
  readonly priority?: 'normal' | 'important';
  readonly showsChildren?: boolean;
}) {
  const saved = await saveAnnouncement(w.comms.ctx, {
    issuerId: w.entity.id,
    ...announcement({ title: input.title, category: 'safety', priority: input.priority ?? 'normal' }),
    audience: { groups: [[{ kind: 'establishment', values: [input.establishmentId ?? w.site.id] }]] },
    readConfirmation: { required: input.confirmation ?? false, ...(input.confirmation ? { dueDays: 5 } : {}) },
    commonArea: input.commonArea ?? false,
    ...(input.showsChildren ? { showsChildren: true, imageAuthorization: { reference: 'Autorização dos responsáveis arquivada' } } : {}),
  });
  if ((await checkPublication(w.comms.ctx, { id: saved.id })).reviewRequired) {
    await submitForReview(w.comms.ctx, { id: saved.id });
    await approve(w, saved.id);
  }
  const draft = await announcementDraft(w.comms.ctx, { id: saved.id });
  return publish(w.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
}

const safetyRule = (w: Plant) => announce(w, { title: 'Uso obrigatório de protetor auricular', confirmation: true, commonArea: true });

const opensOf = (w: Plant) => w.t.db.select().from(intranetAnnouncementOpen).where(eq(intranetAnnouncementOpen.organizationId, w.t.organization.id));
const confirmationsOf = (w: Plant) => w.t.db.select().from(intranetReadConfirmation).where(eq(intranetReadConfirmation.organizationId, w.t.organization.id));
const countersOf = (w: Plant) => w.t.db.select().from(intranetReadershipCounter).where(eq(intranetReadershipCounter.organizationId, w.t.organization.id));

const states = (list: { readonly people: readonly { readonly label: { readonly name: string | null }; readonly state: string; readonly qualifier: string | null }[] }) => list.people
  .map(person => [person.label.name, person.state, person.qualifier]);

describe('the Device Capabilities', () => {
  it('declares the kiosk Read Confirmation for kiosks, identifying a worker, and the Notice Screen, identifying nobody', () => {
    const list = deviceCapabilityList();
    expect(list.find(item => item.code === READ_CONFIRMATION_CAPABILITY)).toMatchObject({
      kinds: ['kiosk'], identifiesWorker: true, labelKey: 'huvela.intranet.device_capabilities.read_confirmation',
    });
    expect(list.find(item => item.code === NOTICE_SCREEN_CAPABILITY)).toMatchObject({
      kinds: ['notice_screen'], identifiesWorker: false, labelKey: 'huvela.intranet.device_capabilities.notice_screen',
    });
  });
});

describe('confirming at a kiosk', () => {
  it('lists what the worker has to confirm without recording an open, and confirms with the method kiosk and the Device', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const worker = { code: w.kioskNumber, pin: PIN };

    const listed = await kioskConfirmations(w.kiosk.ctx, { ...worker, locale: 'pt-br' });
    expect(listed.outcome).toBe('identified');
    if (listed.outcome !== 'identified') return;
    expect(listed.items).toEqual([expect.objectContaining({
      publicationId: published.id, title: 'Uso obrigatório de protetor auricular', issuer: 'Taruvel Indústria', versionNumber: 1, locale: 'pt-br', fallback: false, shared: true,
    })]);
    expect(listed.items[0]!.bodyHtml).toContain('Natal');
    // Looking on a shared Device records nothing.
    expect(await opensOf(w)).toEqual([]);

    const item = listed.items[0]!;
    const done = await expectAuditEvent(w.t, { action: 'intranet.read_confirmation.confirmed', subject: { kind: 'intranet_read_confirmation_request', personId: w.kioskWorker.personId } },
      () => confirmReading(w.kiosk.ctx, { publicationId: published.id, version: item.versionNumber, variant: item.locale, locale: 'pt-br', worker }, { expectedVersion: item.requestVersion }));
    expect(done.state).toBe('confirmed');
    expect(await confirmationsOf(w)).toEqual([expect.objectContaining({ method: 'kiosk', deviceId: w.kioskDevice.id, locale: 'pt-br', fallback: false })]);
    // A confirmation at a kiosk implies an open.
    expect((await opensOf(w)).map(row => row.personId)).toEqual([w.kioskWorker.personId]);
    expect((await countersOf(w))[0]!.opened).toBe(1);

    const again = await kioskConfirmations(w.kiosk.ctx, worker);
    expect(again).toEqual({ outcome: 'identified', items: [] });
    await expect(confirmReading(w.kiosk.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_confirmed' } });

    const list = await confirmations(w.comms.ctx, { publicationId: published.id });
    expect(states(list)).toContainEqual(['Helô Operador', 'confirmed', null]);
  });

  it('shows "kiosk only" on the Follow-up List for a worker with a PIN and no sign-in', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const list = await confirmations(w.comms.ctx, { publicationId: published.id });
    expect(states(list)).toContainEqual(['Helô Operador', 'pending', 'kiosk_only']);
    expect(states(list)).toContainEqual(['Gael Operador', 'pending', 'no_sign_in']);
    // Eight people are addressed, under the floor of ten: the split is never shown.
    expect(states(list)).toContainEqual(['Abel Operador', 'pending', null]);
  });

  it('refuses a person not addressed, answers a wrong PIN as a refusal, and admits nothing but the kiosk', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    // Bia works at São Paulo, outside the plant's Audience, and has a PIN.
    const bia = w.people.bia;
    const biaNumber = w.numberOf(bia, w.first, '99');
    const { code } = await issuePinCode(w.hr.ctx, { personId: bia.personId });
    await setPin(w.kiosk.ctx, { code: biaNumber, oneTimeCode: code, pin: '715480' });
    expect(await kioskConfirmations(w.kiosk.ctx, { code: biaNumber, pin: '715480' })).toEqual({ outcome: 'identified', items: [] });
    await expect(confirmReading(w.kiosk.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker: { code: biaNumber, pin: '715480' } }))
      .rejects.toMatchObject({ code: 'not_found' });

    // A wrong PIN is answered, never thrown, so the attempt counts toward the locks.
    const wrong = await confirmReading(w.kiosk.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker: { code: w.kioskNumber, pin: '111222' } });
    expect(wrong).toMatchObject({ state: 'refused', outcome: 'refused' });
    expect(await kioskConfirmations(w.kiosk.ctx, { code: w.kioskNumber, pin: '111222' })).toMatchObject({ outcome: 'refused' });
    expect(await confirmationsOf(w)).toEqual([]);

    // A Host User cannot confirm for a worker, nor list for one.
    const reader = w.readers[0]!;
    await expect(confirmReading(reader.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker: { code: w.kioskNumber, pin: PIN } }))
      .rejects.toMatchObject({ code: 'no_permission', i18nKey: 'huvela.devices.errors.capability_missing' });
    await expect(kioskConfirmations(reader.ctx, { code: w.kioskNumber, pin: PIN })).rejects.toMatchObject({ code: 'no_permission' });
    // A kiosk without the capability (a punch-only kiosk would be one) is refused too.
    await expect(screenFeed(w.kiosk.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the Notice Screen', () => {
  async function screenWorld() {
    const w = await plant();
    const configurer = await w.t.asUser({ id: 'user-configurer', name: 'configurer' }, { permissions: ['huvela.intranet.configure'] });
    return { ...w, configurer };
  }

  it('enrols a Notice Screen with its Audience, language and rotation, and answers its credential once', async () => {
    const w = await screenWorld();
    const enrolled = await expectAuditEvent(w.t, { action: 'intranet.notice_screen.enrolled', subject: { kind: 'intranet_notice_screen' } },
      () => enrolNoticeScreen(w.configurer.ctx, { name: 'Painel do refeitório', establishmentId: w.site.id, rotationSeconds: 30 }));
    expect(enrolled.credential).toMatch(/^alrd_/);
    expect(enrolled.device).toMatchObject({ kind: 'notice_screen', establishmentId: w.site.id, capabilities: [expect.objectContaining({ code: NOTICE_SCREEN_CAPABILITY, identifiesWorker: false })] });
    expect(enrolled.screen).toMatchObject({ deviceId: enrolled.device.id, establishmentId: w.site.id, locale: 'pt-br', rotationSeconds: 30 });
    const [row] = await w.t.db.select().from(intranetNoticeScreen).where(and(eq(intranetNoticeScreen.organizationId, w.t.organization.id), eq(intranetNoticeScreen.deviceId, enrolled.device.id)));
    expect(row).toBeDefined();

    await expect(enrolNoticeScreen(w.readers[0]!.ctx, { name: 'Painel', establishmentId: w.site.id })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(enrolNoticeScreen(w.configurer.ctx, { name: 'Painel', establishmentId: w.site.id }, { idempotencyKey: 'screens-test-1' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.no_replay' });
    await expect(enrolNoticeScreen(w.configurer.ctx, { name: 'Painel', establishmentId: w.site.id, locale: 'fr' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_locale' } });
    await expect(enrolNoticeScreen(w.configurer.ctx, { name: 'Painel', establishmentId: w.site.id, rotationSeconds: 2 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'rotation_out_of_range' } });
    // A kiosk capability never goes on a Notice Screen.
    await expect(enrolDevice(w.t.ctx, { name: 'Painel', establishmentId: w.site.id, kind: 'notice_screen', capabilities: [READ_CONFIRMATION_CAPABILITY] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'capability_kind' } });
  });

  it('shows the common-area announcements of its Audience, important ones first, with no personal data', async () => {
    const w = await screenWorld();
    const rule = await safetyRule(w);
    const urgent = await announce(w, { title: 'Simulado de evacuação na quinta-feira', commonArea: true, priority: 'important' });
    await announce(w, { title: 'Recesso de fim de ano', commonArea: false });
    await announce(w, { title: 'Obras na sede', commonArea: true, establishmentId: SAO_PAULO });
    const family = await announce(w, { title: 'Visita das famílias', commonArea: true, showsChildren: true });
    const enrolled = await enrolNoticeScreen(w.configurer.ctx, { name: 'Painel do refeitório', establishmentId: w.site.id });
    const screen = await w.t.asMachine({ id: `device:${enrolled.device.id}`, label: enrolled.device.name });

    const feed = await screenFeed(screen.ctx, {});
    expect(feed.screen).toEqual({ name: 'Painel do refeitório', locale: 'pt-br', rotationSeconds: 20 });
    expect(feed.items.map(item => item.id)).toEqual([urgent.id, rule.id]);
    const worker = w.readers[0]!;
    await expect(publication(worker.ctx, { id: family.id })).resolves.toMatchObject({ commonArea: false });
    await expect(printableNotice(worker.ctx, { id: family.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(feed.items[1]).toMatchObject({ title: 'Uso obrigatório de protetor auricular', issuer: 'Taruvel Indústria', priority: 'normal', versionNumber: 1, locale: 'pt-br' });
    // Nobody is named, counted or identified: no person, author, request or reading data.
    const text = JSON.stringify(feed);
    for (const name of ['Operador', 'Clara', 'Comunicação']) expect(text).not.toContain(name);
    for (const operator of w.operators) expect(text).not.toContain(operator.personId);
    expect(text).not.toMatch(/personId|author|confirm|opened|count/i);
    // Reading the screen is not an open.
    expect(await opensOf(w)).toEqual([]);
  });

  it('falls back to its Establishment\'s people when it was enrolled from the Devices page', async () => {
    const w = await screenWorld();
    const rule = await safetyRule(w);
    const plain = await enrolDevice(w.t.ctx, { name: 'Painel da portaria', establishmentId: w.site.id, kind: 'notice_screen', capabilities: [NOTICE_SCREEN_CAPABILITY] });
    const screen = await w.t.asMachine({ id: `device:${plain.device.id}`, label: plain.device.name });
    expect((await screenFeed(screen.ctx, {})).items.map(item => item.id)).toEqual([rule.id]);
  });

  it('cannot confirm, list a worker\'s confirmations or identify anyone', async () => {
    const w = await screenWorld();
    const published = await safetyRule(w);
    const enrolled = await enrolNoticeScreen(w.configurer.ctx, { name: 'Painel do refeitório', establishmentId: w.site.id });
    const screen = await w.t.asMachine({ id: `device:${enrolled.device.id}`, label: enrolled.device.name });
    const worker = { code: w.kioskNumber, pin: PIN };
    await expect(confirmReading(screen.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(confirmReading(screen.ctx, { publicationId: published.id, version: 1, variant: 'pt-br' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(kioskConfirmations(screen.ctx, worker)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(identify(screen.ctx, worker)).rejects.toMatchObject({ code: 'no_permission' });
    // Nor does a Host User read a screen's feed.
    await expect(screenFeed(w.readers[0]!.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    expect(await confirmationsOf(w)).toEqual([]);
  });
});

describe('revoking the Device', () => {
  it('ends the kiosk confirmation and the Notice Screen at once', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const configurer = await w.t.asUser({ id: 'user-configurer', name: 'configurer' }, { permissions: ['huvela.intranet.configure'] });
    const enrolled = await enrolNoticeScreen(configurer.ctx, { name: 'Painel do refeitório', establishmentId: w.site.id });
    const screen = await w.t.asMachine({ id: `device:${enrolled.device.id}`, label: enrolled.device.name });
    expect((await screenFeed(screen.ctx, {})).items).toHaveLength(1);

    await revokeDevice(w.t.ctx, { deviceId: w.kioskDevice.id, reason: 'Tablet substituído' }, { expectedVersion: w.kioskDevice.version });
    await revokeDevice(w.t.ctx, { deviceId: enrolled.device.id, reason: 'Painel retirado' }, { expectedVersion: enrolled.device.version });
    const worker = { code: w.kioskNumber, pin: PIN };
    await expect(kioskConfirmations(w.kiosk.ctx, worker)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(confirmReading(w.kiosk.ctx, { publicationId: published.id, version: 1, variant: 'pt-br', worker })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(screenFeed(screen.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the routes', () => {
  it('serves the kiosk and the screen to their device principals only', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const worker = { code: w.kioskNumber, pin: PIN };
    const listed = await w.kiosk.request<{ outcome: string; items: { requestVersion: number }[] }>(kioskListRoute, { method: 'POST', body: worker });
    expect(listed).toMatchObject({ status: 200, body: { outcome: 'identified' } });
    expect(listed.body.items).toHaveLength(1);
    expect(await w.readers[0]!.request(kioskListRoute, { method: 'POST', body: worker })).toMatchObject({ status: 403, body: { code: 'no_permission' } });

    const confirmed = await w.kiosk.request(kioskConfirmRoute, {
      method: 'POST',
      params: { publicationId: published.id },
      body: { version: 1, variant: 'pt-br', locale: 'pt-br', ...worker },
      headers: { 'if-match': String(listed.body.items[0]!.requestVersion) },
    });
    expect(confirmed).toMatchObject({ status: 200, body: { state: 'confirmed' } });

    expect(await w.kiosk.request(screenRoute)).toMatchObject({ status: 403, body: { code: 'no_permission' } });
    const enrolled = await w.t.asUser({ id: 'user-configurer', name: 'configurer' }, { permissions: ['huvela.intranet.configure'] });
    const response = await enrolled.request<{ device: { id: Id }; credential: string }>(enrolRoute, { method: 'POST', body: { name: 'Painel do refeitório', establishmentId: w.site.id } });
    expect(response.status).toBe(201);
    const screen = await w.t.asMachine({ id: `device:${response.body.device.id}`, label: 'Painel do refeitório' });
    expect(await screen.request(screenRoute)).toMatchObject({ status: 200, body: { items: [expect.objectContaining({ id: published.id })] } });
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/intranet/screens',
    route: enrolRoute,
    arrange: async (t) => {
      const [entity] = await testLegalEntities(t, 1);
      const site = await siteOf(t, entity!);
      return { method: 'POST', body: { name: 'Painel', establishmentId: site.id } };
    },
  });
});
