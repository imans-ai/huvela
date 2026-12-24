/**
 * An Acceptance at a kiosk and detached signatures, through the documents module's entry point: a
 * worker identified by their Worker PIN at an enrolled kiosk acknowledges their own request,
 * recorded with the method `kiosk_pin` and the Device, hashed into the Evidence Chain; refused
 * above `acknowledgement`, for another worker's request, from a principal that does not identify
 * workers, and with a wrong PIN (answered, never thrown); `signDetached` through a test provider,
 * and a typed `unsupported` without one.
 */
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compose } from '../../../server/composition';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { evidenceChainEntry } from '../../../server/kernel/audit/schema';
import { type DeviceKind, enrolDevice, issuePinCode, registerDeviceCapability, registerWorkerDirectory, setPin } from '../../../server/kernel/devices';
import {
  type AcceptanceRequestView, acceptAtKiosk, acceptanceEvidence, acceptanceStatus, detachedSigning, kioskAcceptanceToShow, registerSignatureProvider,
  requestAcceptance, signDetached, storeDocument,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { privacy } from '../../../server/kernel/documents/privacy';
import { acceptance } from '../../../server/kernel/documents/schema';
import { type Id, newId } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, expectAuditEvent, grantFor } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const ROOT = fictionalCnpjRoot('documents-kiosk-test:alpha');
const STATEMENTS = 'kiosktest.acknowledge_statement';
const NOTICES = 'kiosktest.show_notices';

const directory = new Map<string, { personId: Id; relationshipId: Id }>();
const cleanups: (() => void)[] = [];

beforeAll(() => {
  // Composed first, so that the fake Worker Directory below replaces the people area's.
  compose();
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
  cleanups.push(registerDeviceCapability({ code: STATEMENTS, kinds: ['kiosk'], identifiesWorker: true }));
  cleanups.push(registerDeviceCapability({ code: NOTICES, kinds: ['kiosk', 'notice_screen'], identifiesWorker: false }));
  cleanups.push(registerWorkerDirectory({
    find: async (_ctx, input) => directory.get(`${input.legalEntityId}:${input.identifier}`) ?? null,
  }));
});
afterAll(() => cleanups.reverse().forEach(cleanup => cleanup()));

/** A one-line PDF: what the content check accepts. */
const upload = (name: string, text: string) => ({ name, content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });

let entities = 0;

/** A plant with two workers, each with a PIN set at an enrolled kiosk, and the test user holding Grants over Documents and Devices. */
async function plant() {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ clock, permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage', 'huvela.devices.manage'] });
  entities += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, entities * 10 + 1), legalName: `Alfa Quiosques ${entities} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const establishment = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, entities * 10 + 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Fábrica Manaus', subdivision: 'AM',
    timeZone: TimeZone.parse('America/Manaus'),
  });
  const ana = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: entity.id, start: day('2022-03-01'), establishmentId: establishment.id });
  const bruno = t.people.addRelationship({ name: 'Bruno Lima', legalEntityId: entity.id, start: day('2023-05-02'), establishmentId: establishment.id });
  directory.set(`${entity.id}:RN${entities}001`, ana);
  directory.set(`${entity.id}:RN${entities}002`, bruno);
  const kiosk = await enrolled(t, establishment.id);
  const workers = { ana: { ...ana, code: `RN${entities}001`, pin: '480715' }, bruno: { ...bruno, code: `RN${entities}002`, pin: '730518' } };
  for (const worker of Object.values(workers)) {
    const { code } = await issuePinCode(t.ctx, { personId: worker.personId });
    expect(await setPin(kiosk.ctx, { code: worker.code, oneTimeCode: code, pin: worker.pin })).toMatchObject({ outcome: 'identified' });
  }
  return { t, clock, entity, establishment, kiosk, ...workers };
}

/** Enrols a Device and answers its id with a context acting as its device principal. */
async function enrolled(t: TestContext, establishmentId: Id, kind: DeviceKind = 'kiosk', capabilities: readonly string[] = [STATEMENTS]) {
  const issued = await enrolDevice(t.ctx, { name: 'Tablet da portaria', establishmentId, kind, capabilities });
  const ctx = await createTestContext({ clock: t.clock, organization: t.organization, machine: { id: `device:${issued.device.id}`, label: issued.device.name } });
  return { deviceId: issued.device.id, ctx: ctx.ctx };
}

type Plant = Awaited<ReturnType<typeof plant>>;

/** Asks Ana to acknowledge her time statement (or sign it, at a higher level). */
async function askAna(p: Plant, level: 'acknowledgement' | 'simple_signature' = 'acknowledgement'): Promise<AcceptanceRequestView> {
  const statement = await storeDocument(p.t.ctx, {
    type: 'other', relationshipId: p.ana.relationshipId, dataClass: 'time', title: 'Espelho de ponto de outubro', file: upload('espelho.pdf', `outubro ${level}`),
  });
  return requestAcceptance(p.t.ctx, { documentId: statement.id, personId: p.ana.personId, level });
}

const kioskAcceptances = async (p: Plant) => p.t.db.select().from(acceptance).where(and(eq(acceptance.organizationId, p.t.organization.id), eq(acceptance.authenticationMethod, 'kiosk_pin')));

describe('an acknowledgement at a kiosk', () => {
  it('shows the identified worker their request and records the acknowledgement with the method kiosk_pin and the Device', async () => {
    const p = await plant();
    const request = await askAna(p);
    const answer = await kioskAcceptanceToShow(p.kiosk.ctx, { requestId: request.id, code: p.ana.code, pin: p.ana.pin, locale: 'pt-br' });
    if (answer.outcome !== 'identified') throw new Error(`refused: ${answer.reason}`);
    expect(answer.shown).toMatchObject({ locale: 'pt-br', builtIn: true, contentHash: request.contentHash, request: { id: request.id, level: 'acknowledgement' } });
    expect(answer.shown.statement).toMatch(/tomei ciência/);
    expect(answer.shown.content).toMatchObject({ kind: 'file', fileName: 'espelho.pdf' });

    const done = await expectAuditEvent(p.t, {
      action: 'documents.acceptance.recorded',
      subject: { kind: 'acceptance', personId: p.ana.personId },
      changed: [{ field: 'acceptance.device_id' }],
    }, () => acceptAtKiosk(p.kiosk.ctx, {
      requestId: request.id, code: p.ana.code, pin: p.ana.pin, contentHash: answer.shown.contentHash, locale: 'pt-br', confirmed: true,
    }, { expectedVersion: request.version }));
    if (done.outcome !== 'accepted') throw new Error(`refused: ${done.reason}`);
    expect(done.request).toMatchObject({ state: 'accepted', acceptance: { level: 'acknowledgement', authenticationMethod: 'kiosk_pin', deviceId: p.kiosk.deviceId } });
    expect((await acceptanceStatus(p.t.ctx, { requestId: request.id })).state).toBe('accepted');

    const evidence = await acceptanceEvidence(p.t.ctx, { acceptanceId: done.request.acceptance!.id });
    expect(evidence).toMatchObject({
      personId: p.ana.personId, authenticationMethod: 'kiosk_pin', deviceId: p.kiosk.deviceId, hostUserId: `device:${p.kiosk.deviceId}`,
      contentHash: request.contentHash, statement: answer.shown.statement, locale: 'pt-br', acceptedAt: p.clock.now(),
    });
    const [chained] = await p.t.db.select().from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.source, 'documents.acceptance'), eq(evidenceChainEntry.sourceId, evidence.id)));
    expect(chained).toMatchObject({ contentHash: evidence.evidenceHash, sequence: evidence.evidenceSequence });
  });

  it('refuses a request above acknowledgement, to show and to accept, and records nothing', async () => {
    const p = await plant();
    const request = await askAna(p, 'simple_signature');
    await expect(kioskAcceptanceToShow(p.kiosk.ctx, { requestId: request.id, code: p.ana.code, pin: p.ana.pin }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.kiosk_acknowledgement_only' });
    await expect(acceptAtKiosk(p.kiosk.ctx, { requestId: request.id, code: p.ana.code, pin: p.ana.pin, contentHash: request.contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'documents.kiosk_acknowledgement_only' } });
    expect((await acceptanceStatus(p.t.ctx, { requestId: request.id })).state).toBe('pending');
    expect(await kioskAcceptances(p)).toEqual([]);
  });

  it('refuses another worker\'s request: not found to show, no access to accept', async () => {
    const p = await plant();
    const request = await askAna(p);
    await expect(kioskAcceptanceToShow(p.kiosk.ctx, { requestId: request.id, code: p.bruno.code, pin: p.bruno.pin })).rejects.toMatchObject({ code: 'not_found' });
    await expect(acceptAtKiosk(p.kiosk.ctx, { requestId: request.id, code: p.bruno.code, pin: p.bruno.pin, contentHash: request.contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_not_yours' });
    expect(await kioskAcceptances(p)).toEqual([]);
  });

  it('refuses a principal that does not identify workers: a kiosk without such a capability, a Notice Screen, a signed-in user', async () => {
    const p = await plant();
    const request = await askAna(p);
    const input = { requestId: request.id, code: p.ana.code, pin: p.ana.pin, contentHash: request.contentHash, confirmed: true };
    const plainKiosk = await enrolled(p.t, p.establishment.id, 'kiosk', [NOTICES]);
    const screen = await enrolled(p.t, p.establishment.id, 'notice_screen', [NOTICES]);
    for (const ctx of [plainKiosk.ctx, screen.ctx, p.t.ctx]) {
      await expect(acceptAtKiosk(ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
      await expect(kioskAcceptanceToShow(ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
    }
    expect(await kioskAcceptances(p)).toEqual([]);
  });

  it('answers a wrong PIN with the identification\'s refusal, never thrown, and accepts nothing', async () => {
    const p = await plant();
    const request = await askAna(p);
    const answer = await acceptAtKiosk(p.kiosk.ctx, { requestId: request.id, code: p.ana.code, pin: '913572', contentHash: request.contentHash, confirmed: true });
    expect(answer).toMatchObject({ outcome: 'refused', reason: 'not_recognised', i18nKey: 'huvela.devices.refusals.not_recognised', attemptsLeft: 4 });
    expect(await kioskAcceptanceToShow(p.kiosk.ctx, { requestId: request.id, code: 'RN9999', pin: p.ana.pin })).toMatchObject({ outcome: 'refused', reason: 'not_recognised' });
    expect((await acceptanceStatus(p.t.ctx, { requestId: request.id })).state).toBe('pending');
  });

  it('keeps the checks of the app: the text shown, the confirmation and the version last read', async () => {
    const p = await plant();
    const request = await askAna(p);
    const base = { requestId: request.id, code: p.ana.code, pin: p.ana.pin, contentHash: request.contentHash, confirmed: true };
    await expect(acceptAtKiosk(p.kiosk.ctx, { ...base, contentHash: sha256('other text') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.content_changed' });
    await expect(acceptAtKiosk(p.kiosk.ctx, { ...base, confirmed: false })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.confirmation_required' });
    await expect(acceptAtKiosk(p.kiosk.ctx, base, { expectedVersion: request.version + 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await acceptAtKiosk(p.kiosk.ctx, base)).toMatchObject({ outcome: 'accepted' });
    await expect(acceptAtKiosk(p.kiosk.ctx, base)).rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
  });
});

describe('a detached signature', () => {
  const bytes = new TextEncoder().encode('0000000001AFD de teste\r\n');

  it('answers a typed unsupported while no provider holds the certificate, and refuses what it cannot sign', async () => {
    const t = await createTestContext({ permissions: 'all' });
    expect(detachedSigning('developer')).toBe(false);
    await expect(signDetached(t.ctx, { bytes, holder: 'developer' }))
      .rejects.toMatchObject({ code: 'unsupported', i18nKey: 'huvela.acceptance.errors.detached_signing_unavailable', params: { holder: 'developer' } });
    // A provider that only collects signatures from people signs no files.
    const collector = registerSignatureProvider({ key: 'fake-collector', levels: ['qualified_signature'], start: async () => ({ reference: 'r' }) });
    try {
      await expect(signDetached(t.ctx, { bytes, holder: 'developer' })).rejects.toMatchObject({ code: 'unsupported' });
    }
    finally {
      collector();
    }
    await expect(signDetached(t.ctx, { bytes: new Uint8Array(), holder: 'developer' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.signing_empty_file' });
    await expect(signDetached(t.ctx, { bytes, holder: 'employer' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.signing_employer_entity' });
  });

  it('signs through the provider that holds the holder\'s certificate', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const entityId = newId();
    const calls: { holder: string; legalEntityId: Id | null; hash: string }[] = [];
    const unregister = registerSignatureProvider({
      key: 'fake-cades',
      levels: [],
      holders: ['employer'],
      start: async () => ({ reference: 'unused' }),
      signDetached: async (signed, holder, scope) => {
        calls.push({ holder, legalEntityId: scope.legalEntityId, hash: sha256(signed) });
        return new TextEncoder().encode(`signature-of-${sha256(signed)}`);
      },
    });
    try {
      expect(detachedSigning('employer')).toBe(true);
      expect(detachedSigning('developer')).toBe(false);
      const signature = await signDetached(t.ctx, { bytes, holder: 'employer', legalEntityId: entityId });
      expect(signature).toMatchObject({ providerKey: 'fake-cades', holder: 'employer', format: 'cades', contentHash: sha256(bytes), signedAt: TEST_NOW });
      expect(new TextDecoder().decode(signature.signature)).toBe(`signature-of-${sha256(bytes)}`);
      expect(calls).toEqual([{ holder: 'employer', legalEntityId: entityId, hash: sha256(bytes) }]);
      await expect(signDetached(t.ctx, { bytes, holder: 'developer' })).rejects.toMatchObject({ code: 'unsupported' });
    }
    finally {
      unregister();
    }
  });
});
