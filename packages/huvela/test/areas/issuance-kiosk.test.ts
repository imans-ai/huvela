import { beforeAll, expect, it, vi } from 'vitest';
import confirmRoute from '../../server/api/huvela/ui/issuance/kiosk/confirm.post';
import openRoute from '../../server/api/huvela/ui/issuance/kiosk/open.post';
import { CONFIRM_RECEIPT_CAPABILITY, confirmIssuance, disputeLine, kioskIssuances, pending, perform, registerSource } from '../../server/areas/issuance';
import { ppeCard, requirements, saveItem, saveRule } from '../../server/areas/safety';
import { compose } from '../../server/composition';
import { enrolDevice, issuePinCode, registerDeviceCapability, registerWorkerDirectory, setPin } from '../../server/kernel/devices';
import { acceptanceEvidence, acceptanceStatus, requestAcceptance, storeDocument } from '../../server/kernel/documents';
import { defaults } from '../../server/kernel/documents/defaults';
import type { Id } from '../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../server/kernel/seeding';
import { createEstablishment } from '../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../server/kernel/time';
import { people } from '../../server/kernel/people-port';
import { createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../support';

const directory = new Map<Id, Map<string, { personId: Id; relationshipId: Id }>>();
const otherCapability = 'kiosktest.other';
const assetsDispute = vi.fn();
let uniformLevel: 'acknowledgement' | 'simple_signature' = 'acknowledgement';

beforeAll(() => {
  compose();
  registerDefaults('documents', defaults);
  registerDeviceCapability({ code: otherCapability, kinds: ['kiosk'], identifiesWorker: true });
  registerWorkerDirectory({ find: async (_ctx, input) => directory.get(input.legalEntityId)?.get(input.identifier) ?? null });
  registerSource({
    key: 'fixture-uniform', owner: 'assets',
    async due() { return { lines: [{ key: 'uniform', kind: 'uniform', label: 'Uniform', reason: 'kit', options: [] }], elsewhere: 0 }; },
    async commit(ctx, { relationshipId }) {
      const document = await storeDocument(ctx, {
        type: 'other', relationshipId, title: 'Uniform terms', dataClass: 'employment',
        file: { name: 'terms.pdf', content: Buffer.from('%PDF-1.4\n% Fictional uniform terms\n%%EOF\n').toString('base64') },
      });
      const person = await people(ctx).employment(ctx, { relationshipId });
      if (!person) throw new Error('Missing fictional worker');
      const request = await requestAcceptance(ctx, { documentId: document.id, personId: person.personId, level: uniformLevel });
      return [{ ownerRef: document.id, label: 'Uniform', kind: 'uniform', acceptanceId: request.id }];
    },
    async holdings() { return []; },
    async pending() { return []; },
    async dispute(_ctx, input) { assetsDispute(input); },
  });
});

async function fixture() {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.devices.manage', 'huvela.documents.manage', 'huvela.documents.view', 'huvela.issuance.perform', 'huvela.issuance.pending_view', 'huvela.safety.equipment_issue', 'huvela.safety.view'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  if (!legalEntityId) throw new Error('Missing fixture entity');
  const on = LocalDate.parse('2026-10-01');
  const site = await createEstablishment(t.ctx, { name: 'Fictional plant', registrationNumber: '1', legalEntityId, headOffice: true, openedOn: on, timeZone: TimeZone.parse('Europe/Lisbon') });
  const worker = t.people.addRelationship({ name: 'Fictional Worker', legalEntityId, establishmentId: site.id, start: on });
  const other = t.people.addRelationship({ name: 'Other Worker', legalEntityId, establishmentId: site.id, start: on });
  const credentials = { code: 'RN001', pin: '480715' };
  const otherCredentials = { code: 'RN002', pin: '730518' };
  directory.set(legalEntityId, new Map([[credentials.code, worker], [otherCredentials.code, other]]));
  const device = async (capability: string) => {
    const { device } = await enrolDevice(t.ctx, { name: capability, establishmentId: site.id, kind: 'kiosk', capabilities: [capability] });
    const session = await t.asMachine({ id: `device:${device.id}`, label: device.name });
    return { kiosk: session.ctx, session, device };
  };
  const { kiosk, session, device: counter } = await device(CONFIRM_RECEIPT_CAPABILITY);
  for (const [person, proof] of [[worker, credentials], [other, otherCredentials]] as const) {
    const { code } = await issuePinCode(t.ctx, { personId: person.personId });
    expect(await setPin(kiosk, { ...proof, oneTimeCode: code })).toMatchObject({ outcome: 'identified' });
  }
  await saveRule(t.ctx, { code: 'fixture-boots', kind: 'equipment', target: 'boots', from: on });
  const boots = await saveItem(t.ctx, { legalEntityId, type: 'boots', details: { manufacturer: 'Fictional', model: 'Boots', durable: false, sizes: [], certificate: null } });
  const sitting = await perform(t.ctx, {
    relationshipId: worker.relationshipId, place: 'Storeroom', selections: [
      { source: 'safety', key: 'boots', optionId: boots.id, quantity: 1, guidance: 'Check the fit', exceptionReason: 'Fictional catalogue' },
      { source: 'fixture-uniform', key: 'uniform', quantity: 1 },
    ],
  });
  return { t, worker, credentials, otherCredentials, device, counter, kiosk, session, sitting };
}

async function show(f: Awaited<ReturnType<typeof fixture>>) {
  const answer = await kioskIssuances(f.kiosk, { ...f.credentials, locale: 'en' });
  if (answer.outcome !== 'identified' || !answer.sittings[0]) throw new Error('No open sitting');
  return answer.sittings[0];
}

it('records the hand-over before confirmation; confirms both owners in one PIN ceremony with distinct evidence', async () => {
  const f = await fixture();
  expect(await pending(f.t.ctx, { scope: 'counter' })).toMatchObject([{ id: f.sitting.id, awaiting: 2 }]);
  const shown = await show(f);
  const input = { ...f.credentials, issuanceId: shown.id, hash: shown.hash, locale: shown.locale, confirmed: true };
  await expect(confirmIssuance(f.kiosk, { ...input, hash: 'stale' })).rejects.toMatchObject({ code: 'version_conflict' });
  const done = await expectAuditEvent(f.t, { action: 'issuance.sitting.confirmed_at_kiosk' }, () => confirmIssuance(f.kiosk, input));
  expect(done).toMatchObject({ outcome: 'confirmed', confirmed: 2, disputed: 0 });
  if (done.outcome !== 'confirmed') throw new Error('PIN refused');
  expect(done.bundleId).toBeTruthy();
  expect(shown.items).toHaveLength(2);
  expect(new Set(shown.items.map(item => item.contentHash)).size).toBe(2);
  for (const item of shown.items) {
    const status = await acceptanceStatus(f.t.ctx, { requestId: item.request.id });
    expect(status.state).toBe('accepted');
    const evidence = await acceptanceEvidence(f.t.ctx, { acceptanceId: status.acceptanceId! });
    expect(evidence).toMatchObject({ bundleId: done.bundleId, statement: item.statement, contentHash: item.contentHash, personId: f.worker.personId,
      deviceId: f.counter.id, hostUserId: `device:${f.counter.id}`, authenticationMethod: 'kiosk_pin' });
  }
  expect(await kioskIssuances(f.kiosk, f.credentials)).toMatchObject({ sittings: [] });
});

it('returns disputed lines to their owners and confirms only the other lines', async () => {
  const f = await fixture();
  const shown = await show(f);
  const boots = shown.lines.find(line => line.kind === 'ppe')!;
  const uniform = shown.lines.find(line => line.kind === 'uniform')!;
  await expectAuditEvent(f.t, { action: 'safety.ppe_issue.disputed' }, () => confirmIssuance(f.kiosk, {
    ...f.credentials, issuanceId: shown.id, locale: shown.locale, hash: shown.hash, confirmed: true,
    disputedLines: [{ lineId: boots.id, account: 'I did not receive the boots' }],
  }));
  expect(await acceptanceStatus(f.t.ctx, { requestId: boots.acceptanceId! })).toMatchObject({ state: 'withdrawn' });
  expect(await acceptanceStatus(f.t.ctx, { requestId: uniform.acceptanceId! })).toMatchObject({ state: 'accepted' });
  expect(await requirements(f.t.ctx, { relationshipIds: [f.worker.relationshipId], date: LocalDate.parse('2026-11-14') }))
    .toEqual(expect.arrayContaining([expect.objectContaining({ target: 'boots', state: 'pending' })]));

  const g = await fixture();
  const next = await show(g);
  const line = next.lines.find(line => line.kind === 'uniform')!;
  await expectAuditEvent(g.t, { action: 'issuance.sitting.disputed_at_kiosk' }, () => disputeLine(g.kiosk, {
    ...g.credentials, issuanceId: next.id, hash: next.hash, locale: next.locale, lineId: line.id, account: 'No uniform',
  }));
  expect(assetsDispute).toHaveBeenCalledWith(expect.objectContaining({ account: 'No uniform' }));
  expect(await acceptanceStatus(g.t.ctx, { requestId: line.acceptanceId! })).toMatchObject({ state: 'withdrawn' });
});

it('admits only the enrolled capability and the identified relationship; PIN refusals remain visible to rate limits', async () => {
  const f = await fixture();
  const shown = await show(f);
  const input = { issuanceId: shown.id, hash: shown.hash, locale: shown.locale, confirmed: true };
  await expect(kioskIssuances(f.t.ctx, f.credentials)).rejects.toMatchObject({ code: 'no_permission' });
  const denied = await f.t.request(openRoute, { method: 'POST', body: f.credentials });
  expect(denied.status).toBe(403);
  expect(denied.headers.get('cache-control')).toContain('no-store');
  expect((await f.session.request(openRoute, { method: 'POST', body: f.credentials, headers: { 'idempotency-key': 'replay' } })).status).toBe(400);
  expect((await f.session.request(confirmRoute, { method: 'POST', body: { ...input, ...f.credentials }, headers: { 'if-match': '1' } })).status).toBe(400);
  const { kiosk } = await f.device(otherCapability);
  await expect(confirmIssuance(kiosk, { ...input, ...f.credentials })).rejects.toMatchObject({ code: 'no_permission' });
  expect(await kioskIssuances(f.kiosk, f.otherCredentials)).toMatchObject({ sittings: [] });
  await expect(confirmIssuance(f.kiosk, { ...input, ...f.otherCredentials })).rejects.toMatchObject({ code: 'not_found' });
  await expect(disputeLine(f.kiosk, { ...input, ...f.otherCredentials, lineId: shown.lines[0]!.id, account: 'No' })).rejects.toMatchObject({ code: 'not_found' });
  const bad = { ...f.credentials, pin: '908162' };
  expect(await confirmIssuance(f.kiosk, { ...input, ...bad })).toMatchObject({ outcome: 'refused', reason: 'not_recognised', attemptsLeft: 4 });
  expect(await confirmIssuance(f.kiosk, { ...input, ...bad })).toMatchObject({ outcome: 'refused', attemptsLeft: 3 });
  expect(await ppeCard(f.t.ctx, { relationshipId: f.worker.relationshipId })).toHaveLength(1);
});

it('does not sign a term that requires more than an acknowledgement', async () => {
  uniformLevel = 'simple_signature';
  try {
    const f = await fixture();
    const shown = await show(f);
    expect(shown.canConfirm).toBe(false);
    await expect(confirmIssuance(f.kiosk, { ...f.credentials, issuanceId: shown.id, hash: shown.hash, locale: shown.locale, confirmed: true }))
      .rejects.toMatchObject({ code: 'domain_rule_violated' });
    for (const item of shown.items) expect(await acceptanceStatus(f.t.ctx, { requestId: item.request.id })).toMatchObject({ state: 'pending' });
  }
  finally {
    uniformLevel = 'acknowledgement';
  }
});
