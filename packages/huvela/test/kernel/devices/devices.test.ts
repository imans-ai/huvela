/**
 * The `devices` kernel module through its entry point (ADR 0173): enrolment, rotation and
 * revocation of a Device and its credential; the bearer resolver and the device principal, which
 * carries only the enrolled capabilities; the Device Capability registry and its closed list per
 * kind; the Worker PIN handed over in person; identification at a kiosk with a valid PIN, a wrong
 * one and a locked one, never a silent refusal; typed errors; audit events; the migration and the
 * routes' access cases.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@imans/app-kit';
import { compose } from '../../../server/composition';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import {
  type DeviceKind, type Identified, type Refusal, devicePrincipal, devices, enrolDevice, identify, issuePinCode, pinStatus, registerDeviceCapability,
  registerWorkerDirectory, requireDeviceCapability, resetPin, resolveDeviceCredential, revokeDevice, rotateDevice, searchPinPeople, setPin,
} from '../../../server/kernel/devices';
import { devicesAttempt, devicesPin } from '../../../server/kernel/devices/schema';
import type { Id } from '../../../server/kernel/ids';
import { newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { Duration } from '../../../server/kernel/quantities';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import listRoute from '../../../server/api/huvela/ui/devices/index.get';
import enrolRoute from '../../../server/api/huvela/ui/devices/index.post';
import revokeRoute from '../../../server/api/huvela/ui/devices/[id]/revoke.post';
import codeRoute from '../../../server/api/huvela/ui/devices/pins/[personId]/code.post';
import {
  TEST_NOW, type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('devices-test:alpha');
const PUNCH = 'devicestest.punch';
const NOTICES = 'devicestest.show_notices';
const READ = 'devicestest.read_only';

/** Registration Numbers the fake Worker Directory answers, per Legal Entity. */
const directory = new Map<string, { personId: Id; relationshipId: Id }>();
const restore: (() => void)[] = [];

beforeAll(() => {
  compose();
  restore.push(registerDeviceCapability({ code: PUNCH, kinds: ['kiosk'], identifiesWorker: true }));
  restore.push(registerDeviceCapability({ code: NOTICES, kinds: ['notice_screen'], identifiesWorker: false }));
  restore.push(registerDeviceCapability({ code: READ, kinds: ['kiosk', 'notice_screen'], identifiesWorker: false }));
  restore.push(registerWorkerDirectory({
    find: async (_ctx, input) => directory.get(`${input.legalEntityId}:${input.identifier}`) ?? null,
  }));
});

afterAll(() => {
  for (const undo of restore.reverse()) undo();
});

let entities = 0;

/** A Brazilian Legal Entity of `t` with its plant at Manaus. */
async function plantOf(t: TestContext) {
  entities += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, entities * 10 + 1), legalName: `Alfa Dispositivos ${entities} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const plant = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, entities * 10 + 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Fábrica Manaus', subdivision: 'AM',
    timeZone: TimeZone.parse('America/Manaus'),
  });
  return { entity, plant };
}

/** A Legal Entity with a plant, an HR user holding the manage Permission and a Grant, and one worker. */
async function world(clock = manualClock(TEST_NOW)) {
  const t = await createTestContext({ clock, permissions: 'all' });
  const { entity, plant } = await plantOf(t);
  const hr = await t.asUser({ id: 'hr' }, { permissions: ['huvela.devices.manage'] });
  await grantFor(t, hr, { capabilities: ['huvela.devices.manage'], dataClasses: ['directory'] });
  const ana = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: entity.id, start: day('2022-03-01'), establishmentId: plant.id });
  const number = `RN${entities}0042`;
  directory.set(`${entity.id}:${number}`, { personId: ana.personId, relationshipId: ana.relationshipId });
  return { t, clock, entity, plant, hr, ana, number };
}

type World = Awaited<ReturnType<typeof world>>;

/** Enrols a Device and answers it with a context acting as its device principal. */
async function enrolled(w: World, kind: DeviceKind = 'kiosk', capabilities: readonly string[] = [PUNCH]) {
  const issued = await enrolDevice(w.t.ctx, { name: 'Tablet da portaria', establishmentId: w.plant.id, kind, capabilities });
  const kiosk = await createTestContext({ clock: w.clock, organization: w.t.organization, machine: { id: `device:${issued.device.id}`, label: issued.device.name } });
  return { ...issued, kiosk };
}

const resolve = (t: TestContext, secret: string) => resolveDeviceCredential({ secret, database: { db: t.db as AppDatabase } });

/** Hands Ana a code and sets her PIN at the kiosk. */
async function withPin(w: World, kiosk: TestContext, pin = '480715') {
  const { code } = await issuePinCode(w.hr.ctx, { personId: w.ana.personId });
  const answer = await setPin(kiosk.ctx, { code: w.number, oneTimeCode: code, pin });
  expect(answer.outcome).toBe('identified');
  return pin;
}

describe('enrolling a Device', () => {
  it('enrols a kiosk for an Establishment with its capabilities and answers its credential once', async () => {
    const w = await world();
    const issued = await expectAuditEvent(w.t, {
      action: 'devices.device.enrolled',
      subject: { kind: 'device' },
      changed: [{ field: 'devices_device.kind', to: 'kiosk' }],
    }, () => enrolDevice(w.t.ctx, { name: '  Tablet da portaria ', establishmentId: w.plant.id, kind: 'kiosk', capabilities: [PUNCH, READ, PUNCH] }));
    expect(issued.credential).toMatch(/^alrd_[\w-]{43}$/);
    expect(issued.device).toMatchObject({
      name: 'Tablet da portaria', establishmentId: w.plant.id, establishmentName: 'Fábrica Manaus', legalEntityId: w.entity.id, kind: 'kiosk', state: 'active',
      credentialHint: issued.credential.slice(-4), rotations: 0, version: 1,
    });
    expect(issued.device.capabilities.map(item => item.code)).toEqual([PUNCH, READ]);
    expect(issued.device.capabilities[0]).toMatchObject({ labelKey: 'huvela.devicestest.device_capabilities.punch', identifiesWorker: true });
    const listed = await devices(w.t.ctx, {});
    expect(listed.items.map(item => item.id)).toEqual([issued.device.id]);
    expect(JSON.stringify(await auditEventsOf(w.t))).not.toContain(issued.credential);
  });

  it('refuses a capability that is not registered, one that does not fit the kind, none at all, and a name left blank', async () => {
    const w = await world();
    const enrol = (kind: DeviceKind, capabilities: string[], name = 'Painel do refeitório') => enrolDevice(w.t.ctx, { name, establishmentId: w.plant.id, kind, capabilities });
    await expect(enrol('kiosk', ['devicestest.unknown'])).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.unknown_capability' });
    await expect(enrol('notice_screen', [PUNCH])).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.devices.errors.capability_kind', params: { capability: PUNCH, kind: 'notice_screen' } });
    await expect(enrol('kiosk', [NOTICES])).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'capability_kind' } });
    await expect(enrol('kiosk', [])).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.no_capability' });
    await expect(enrol('kiosk', [PUNCH], '   ')).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['name'] }] } });
    await expect(enrolDevice(w.t.ctx, { name: 'X', establishmentId: newId(), kind: 'kiosk', capabilities: [PUNCH] })).rejects.toMatchObject({ code: 'not_found' });
    expect((await devices(w.t.ctx, {})).items).toEqual([]);
  });

  it('takes no idempotency key, whose replay would keep the secret', async () => {
    const w = await world();
    await expect(enrolDevice(w.t.ctx, { name: 'Tablet', establishmentId: w.plant.id, kind: 'kiosk', capabilities: [PUNCH] }, { idempotencyKey: 'devices-test-1' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.no_replay' });
  });

  it('keeps the registry closed: no worker identification on a Notice Screen, no Host Permission, well-formed codes only', () => {
    expect(() => registerDeviceCapability({ code: 'devicestest.badge', kinds: ['notice_screen'], identifiesWorker: true })).toThrow(TypeError);
    expect(() => registerDeviceCapability({ code: 'huvela.time.punch', kinds: ['kiosk'], identifiesWorker: true })).toThrow(TypeError);
    expect(() => registerDeviceCapability({ code: 'devicestest.Punch', kinds: ['kiosk'], identifiesWorker: true })).toThrow(TypeError);
    expect(() => registerDeviceCapability({ code: 'devicestest.none', kinds: [], identifiesWorker: false })).toThrow(TypeError);
    expect(() => registerDeviceCapability({ code: PUNCH, kinds: ['kiosk'], identifiesWorker: false })).toThrow(TypeError);
    expect(() => registerDeviceCapability({ code: PUNCH, kinds: ['kiosk'], identifiesWorker: true })()).not.toThrow();
  });
});

describe('the device principal', () => {
  it('resolves the credential into a machine credential that holds no Host Permission', async () => {
    const w = await world();
    const { device, credential } = await enrolled(w);
    expect(await resolve(w.t, credential)).toEqual({ id: `device:${device.id}`, organizationId: w.t.organization.id, label: 'Tablet da portaria', permissions: [] });
    expect(await resolve(w.t, `${credential.slice(0, -1)}${credential.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    expect(await resolve(w.t, 'imans_api_key_of_another_kind')).toBeNull();
  });

  it('carries only the capabilities the Device was enrolled with', async () => {
    const w = await world();
    const { device, kiosk } = await enrolled(w, 'kiosk', [READ]);
    expect(await devicePrincipal(kiosk.ctx, {})).toMatchObject({ deviceId: device.id, kind: 'kiosk', establishmentId: w.plant.id, legalEntityId: w.entity.id, capabilities: [READ] });
    await expect(requireDeviceCapability(kiosk.ctx, READ)).resolves.toMatchObject({ deviceId: device.id });
    await expect(requireDeviceCapability(kiosk.ctx, PUNCH)).rejects.toMatchObject({ code: 'no_permission', i18nKey: 'huvela.devices.errors.capability_missing' });
    expect(await devicePrincipal(w.t.ctx, {})).toBeNull();
    const apiKey = await createTestContext({ organization: w.t.organization, machine: { id: 'api-key-1', label: 'Integração' } });
    expect(await devicePrincipal(apiKey.ctx, {})).toBeNull();
  });

  it('is never another Organization\'s Device', async () => {
    const w = await world();
    const { device } = await enrolled(w);
    const other = await createTestContext({ machine: { id: `device:${device.id}`, label: 'Forged' } });
    expect(await devicePrincipal(other.ctx, {})).toBeNull();
    expect((await devices(other.ctx, {})).items).toEqual([]);
  });
});

describe('rotating and revoking a Device', () => {
  it('rotates the credential: the old one stops working at once', async () => {
    const w = await world();
    const { device, credential } = await enrolled(w);
    await expect(rotateDevice(w.t.ctx, { deviceId: device.id }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    const rotated = await expectAuditEvent(w.t, {
      action: 'devices.device.rotated',
      subject: { kind: 'device', id: device.id },
      changed: [{ field: 'devices_device.rotations', from: 0, to: 1 }],
    }, () => rotateDevice(w.t.ctx, { deviceId: device.id }, { expectedVersion: device.version }));
    expect(rotated.credential).not.toBe(credential);
    expect(rotated.device).toMatchObject({ rotations: 1, version: 2, credentialHint: rotated.credential.slice(-4), establishmentName: 'Fábrica Manaus' });
    expect(await resolve(w.t, credential)).toBeNull();
    expect(await resolve(w.t, rotated.credential)).toMatchObject({ id: `device:${device.id}` });
    await expect(rotateDevice(w.t.ctx, { deviceId: newId() })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('revokes for good, with a reason, and publishes the revocation', async () => {
    const w = await world();
    const { device, credential, kiosk } = await enrolled(w);
    await expect(revokeDevice(w.t.ctx, { deviceId: device.id, reason: '  ' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.reason_required' });
    const revoked = await expectAuditEvent(w.t, {
      action: 'devices.device.revoked',
      subject: { kind: 'device', id: device.id },
    }, () => revokeDevice(w.t.ctx, { deviceId: device.id, reason: 'Tablet furtado' }, { expectedVersion: device.version }));
    expect(revoked).toMatchObject({ state: 'revoked', revokedReason: 'Tablet furtado', revokedAt: w.clock.now(), version: 2 });
    expect(await resolve(w.t, credential)).toBeNull();
    expect(await devicePrincipal(kiosk.ctx, {})).toBeNull();
    const events = await w.t.db.select({ type: outboxEvent.type }).from(outboxEvent).where(eq(outboxEvent.organizationId, w.t.organization.id));
    expect(events.map(event => event.type)).toContain('devices.device.revoked.v1');
    await expect(rotateDevice(w.t.ctx, { deviceId: device.id })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.devices.errors.device_revoked' });
    await expect(revokeDevice(w.t.ctx, { deviceId: device.id, reason: 'De novo' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    expect((await devices(w.t.ctx, {})).items).toEqual([]);
    expect((await devices(w.t.ctx, { includeRevoked: true })).items.map(item => item.state)).toEqual(['revoked']);
  });
});

describe('the Worker PIN, in person', () => {
  it('issues a one-time code to a worker the Grant covers, and refuses a viewer without one', async () => {
    const w = await world();
    const issued = await expectAuditEvent(w.hr, {
      action: 'devices.pin.code_issued',
      subject: { kind: 'worker_pin', personId: w.ana.personId },
    }, () => issuePinCode(w.hr.ctx, { personId: w.ana.personId }));
    expect(issued.code).toMatch(/^\d{4} \d{4}$/);
    expect(issued.expiresAt).toEqual(Instant.plus(TEST_NOW, Duration.hours(7 * 24)));
    expect(issued.status).toMatchObject({ personId: w.ana.personId, name: 'Ana Prado', state: 'code_issued', pinSetAt: null, version: 1 });
    expect(JSON.stringify(await auditEventsOf(w.t))).not.toContain(issued.code.replace(' ', ''));
    const [row] = await w.t.db.select().from(devicesPin).where(eq(devicesPin.personId, w.ana.personId));
    expect(row?.codeHash).toMatch(/^scrypt\$/);
    const stranger = await w.t.asUser({ id: 'stranger' }, { permissions: ['huvela.devices.manage'] });
    await expect(issuePinCode(stranger.ctx, { personId: w.ana.personId })).rejects.toMatchObject({ code: 'no_access' });
    await expect(pinStatus(w.hr.ctx, { personId: newId() })).rejects.toMatchObject({ code: 'not_found' });
    expect((await searchPinPeople(w.hr.ctx, { text: 'Ana' })).map(item => item.state)).toEqual(['code_issued']);
    expect(await searchPinPeople(stranger.ctx, { text: 'Ana' })).toEqual([]);
  });

  it('expires an unused code, and refuses a new code while the worker has a PIN', async () => {
    const w = await world();
    await issuePinCode(w.hr.ctx, { personId: w.ana.personId });
    w.clock.advance(Duration.hours(8 * 24));
    expect((await pinStatus(w.hr.ctx, { personId: w.ana.personId })).state).toBe('code_expired');
    const { kiosk } = await enrolled(w);
    await withPin(w, kiosk);
    await expect(issuePinCode(w.hr.ctx, { personId: w.ana.personId })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.devices.errors.pin_active' });
    expect((await pinStatus(w.hr.ctx, { personId: w.ana.personId })).state).toBe('active');
  });
});

describe('at a kiosk', () => {
  it('sets the PIN from the code and identifies the worker with it', async () => {
    const w = await world();
    const { device, kiosk } = await enrolled(w);
    const { code } = await issuePinCode(w.hr.ctx, { personId: w.ana.personId });
    await expect(setPin(kiosk.ctx, { code: w.number, oneTimeCode: code, pin: '123456' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.pin_sequence' });
    await expect(setPin(kiosk.ctx, { code: w.number, oneTimeCode: code, pin: '12345' })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['pin'] }] } });
    const set = await expectAuditEvent(kiosk, {
      action: 'devices.pin.set',
      subject: { kind: 'worker_pin', personId: w.ana.personId },
    }, () => setPin(kiosk.ctx, { code: ` ${w.number} `, oneTimeCode: code.replace(' ', '-'), pin: '480715' }));
    expect(set).toEqual({ outcome: 'identified', personId: w.ana.personId, relationshipId: w.ana.relationshipId, deviceId: device.id, capabilities: [PUNCH], at: TEST_NOW });
    const again = await setPin(kiosk.ctx, { code: w.number, oneTimeCode: code, pin: '480715' });
    expect(again).toMatchObject({ outcome: 'refused', reason: 'no_code', i18nKey: 'huvela.devices.refusals.no_code', fallback: ['ask_hr_for_code', 'browser', 'hr_records'] });
    const answer = await expectAuditEvent(kiosk, {
      action: 'devices.identification.succeeded',
      subject: { kind: 'device', id: device.id, personId: w.ana.personId },
      changed: [{ field: 'devices_attempt.outcome', to: 'identified' }],
    }, () => identify(kiosk.ctx, { code: w.number, pin: '480715' }));
    expect(answer).toMatchObject({ outcome: 'identified', personId: w.ana.personId });
    expect(JSON.stringify(await auditEventsOf(w.t))).not.toContain('480715');
  });

  it('answers every refusal, never silently: an unknown worker, no PIN yet, a code waiting', async () => {
    const w = await world();
    const { kiosk } = await enrolled(w);
    expect(await identify(kiosk.ctx, { code: 'RN-nobody', pin: '480715' })).toMatchObject({ outcome: 'refused', reason: 'not_recognised', attemptsLeft: null, fallback: ['browser', 'hr_records'] });
    expect(await identify(kiosk.ctx, { code: w.number, pin: '480715' })).toMatchObject({ outcome: 'refused', reason: 'pin_not_set', fallback: ['ask_hr_for_code', 'browser', 'hr_records'] });
    await issuePinCode(w.hr.ctx, { personId: w.ana.personId });
    expect(await identify(kiosk.ctx, { code: w.number, pin: '480715' })).toMatchObject({ outcome: 'refused', reason: 'set_pin' });
    await expect(identify(kiosk.ctx, { code: '  ', pin: '480715' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.identifier_required' });
    await expect(identify(kiosk.ctx, { code: w.number, pin: 'abc' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.devices.errors.pin_format' });
    const attempts = await w.t.db.select({ outcome: devicesAttempt.outcome }).from(devicesAttempt).where(eq(devicesAttempt.organizationId, w.t.organization.id));
    expect(attempts.map(item => item.outcome).sort()).toEqual(['not_recognised', 'pin_not_set', 'pin_not_set']);
  });

  it('counts wrong PINs, locks the worker at this Device after five, and releases the lock when it ends', async () => {
    const w = await world();
    const { kiosk } = await enrolled(w);
    const second = await enrolled(w);
    const pin = await withPin(w, kiosk);
    const left: (number | null)[] = [];
    for (let index = 0; index < 4; index += 1) {
      const answer = await identify(kiosk.ctx, { code: w.number, pin: '999990' }) as Refusal;
      expect(answer).toMatchObject({ outcome: 'refused', reason: 'not_recognised' });
      left.push(answer.attemptsLeft);
      w.clock.advance(Duration.seconds(30));
    }
    expect(left).toEqual([4, 3, 2, 1]);
    const locked = await expectAuditEvent(kiosk, {
      action: 'devices.identification.refused',
      subject: { kind: 'device', personId: w.ana.personId },
      changed: [{ field: 'devices_attempt.outcome', to: 'wrong_pin' }],
    }, () => identify(kiosk.ctx, { code: w.number, pin: '999990' })) as Refusal;
    expect(locked).toMatchObject({ outcome: 'refused', reason: 'locked', attemptsLeft: null, fallback: ['another_device', 'browser', 'hr_records'] });
    expect(locked.until).toEqual(Instant.plus(w.clock.now(), Duration.minutes(15)));
    expect(await identify(kiosk.ctx, { code: w.number, pin })).toMatchObject({ outcome: 'refused', reason: 'locked', until: locked.until });
    expect(await identify(second.kiosk.ctx, { code: w.number, pin })).toMatchObject({ outcome: 'identified' });
    w.clock.advance(Duration.minutes(16));
    expect(await identify(kiosk.ctx, { code: w.number, pin })).toMatchObject({ outcome: 'identified' });
  });

  it('lifts every lock when HR resets the PIN in person', async () => {
    const w = await world();
    const { kiosk } = await enrolled(w);
    await withPin(w, kiosk);
    for (let index = 0; index < 5; index += 1) await identify(kiosk.ctx, { code: w.number, pin: '999990' });
    expect(await identify(kiosk.ctx, { code: w.number, pin: '480715' })).toMatchObject({ reason: 'locked' });
    const reset = await expectAuditEvent(w.hr, {
      action: 'devices.pin.reset',
      subject: { kind: 'worker_pin', personId: w.ana.personId },
    }, () => resetPin(w.hr.ctx, { personId: w.ana.personId, reason: 'Esqueceu o PIN' }, { expectedVersion: 2 }));
    expect(reset.status).toMatchObject({ state: 'code_issued', pinSetAt: null });
    w.clock.advance(Duration.seconds(1));
    const answer = await setPin(kiosk.ctx, { code: w.number, oneTimeCode: reset.code, pin: '602913' }) as Identified;
    expect(answer.outcome).toBe('identified');
  });

  it('identifies only at an enrolled kiosk with a capability that identifies a worker', async () => {
    const w = await world();
    const screen = await enrolled(w, 'notice_screen', [NOTICES]);
    const reader = await enrolled(w, 'kiosk', [READ]);
    for (const device of [screen, reader]) {
      await expect(identify(device.kiosk.ctx, { code: w.number, pin: '480715' })).rejects.toMatchObject({ code: 'no_permission', i18nKey: 'huvela.devices.errors.not_a_kiosk' });
    }
    await expect(identify(w.hr.ctx, { code: w.number, pin: '480715' })).rejects.toMatchObject({ code: 'no_permission' });
    const kiosk = await enrolled(w);
    await revokeDevice(w.t.ctx, { deviceId: kiosk.device.id, reason: 'Substituído' });
    await expect(setPin(kiosk.kiosk.ctx, { code: w.number, oneTimeCode: '12345678', pin: '480715' })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('keeps one PIN record per Person, as a slow hash', async () => {
    const w = await world();
    const { kiosk } = await enrolled(w);
    await withPin(w, kiosk);
    const rows = await w.t.db.select().from(devicesPin).where(and(eq(devicesPin.organizationId, w.t.organization.id), eq(devicesPin.personId, w.ana.personId)));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.pinHash).toMatch(/^scrypt\$14\$8\$1\$/);
  });
});

describe('routes', () => {
  it('enrols through the route and refuses an idempotency key there too', async () => {
    const w = await world();
    const created = await w.t.request<{ credential: string }>(enrolRoute, { method: 'POST', body: { name: 'Tablet', establishmentId: w.plant.id, kind: 'kiosk', capabilities: [PUNCH] } });
    expect(created).toMatchObject({ status: 201 });
    expect(created.body.credential).toMatch(/^alrd_/);
    const replay = await w.t.request(enrolRoute, { method: 'POST', body: { name: 'Tablet', establishmentId: w.plant.id, kind: 'kiosk', capabilities: [PUNCH] }, headers: { 'idempotency-key': 'devices-test-route' } });
    expect(replay).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/devices',
    route: listRoute,
    arrange: async (t) => {
      const { plant } = await plantOf(t);
      await enrolDevice(t.ctx, { name: 'Tablet', establishmentId: plant.id, kind: 'kiosk', capabilities: [PUNCH] });
      return {};
    },
    anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
  });

  it('revokes and hands over a code only with the manage Permission', async () => {
    const w = await world();
    const { device } = await enrolled(w);
    const viewer = await w.t.asUser({ id: 'viewer' }, { permissions: [] });
    expect(await viewer.request(revokeRoute, { method: 'POST', params: { id: device.id }, body: { reason: 'x' } })).toMatchObject({ status: 403, body: { code: 'no_permission' } });
    expect(await viewer.request(codeRoute, { method: 'POST', params: { personId: w.ana.personId }, body: {} })).toMatchObject({ status: 403 });
    const ok = await w.hr.request<{ code: string }>(codeRoute, { method: 'POST', params: { personId: w.ana.personId }, body: {} });
    expect(ok).toMatchObject({ status: 201 });
    expect(ok.body.code).toMatch(/^\d{4} \d{4}$/);
  });
});
