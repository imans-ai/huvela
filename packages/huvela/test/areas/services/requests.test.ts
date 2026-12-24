/**
 * Desks, Desk Services and Service Requests of the `services` area through its entry point (ADR
 * 0091, ADR 0092, ADR 0093, ADR 0095): publication rules and version pinning; one Protocol Number
 * series without a Desk prefix; the requester lens never returns an Internal Note, a withheld item
 * or an agent-only outcome; the two keys, conflicts, administrators and break-glass, as data;
 * lists, counts and notifications under the same rule; Messages and states; assisted intake with
 * deliveries and To tell; approval before work; typed errors, audit events and version conflicts.
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ServiceTerms, addNote, askOpinion, askRequester, cancel, catalog, deskRequest, deskRequests, hold, myRequest, myRequests, publishService, recordDelivery, reply, servicesKiosk,
  catalogSearch, followUp, issueDocument, lookupIssuedDocument, markDuplicate, rate, recentSearchMisses, referToEthics, reopen, report, resolve, resume, saveDesk, saveDraft, saveServiceDraft, serviceForm, setDeskLevelSettings, setLetterIssuer, setServiceSettings, submit, transfer, withhold, worklist,
} from '../../../server/areas/services';
import { getEthicsReferral, listEthicsReferrals, saveEthicsChannel } from '../../../server/areas/governance';
import { privacy as servicesPrivacy } from '../../../server/areas/services/privacy';
import { servicesMessage, servicesRequest, servicesRequestAttachment, servicesRequestEvent, servicesServiceVersion } from '../../../server/areas/services/schema';
import { openBreakGlass } from '../../../server/kernel/access';
import { catalogue, evaluateBoard } from '../../../server/kernel/analytics';
import { decideCase, pendingApprovals, publishRouteVariant } from '../../../server/kernel/approvals';
import { enrolDevice, issuePinCode, registerWorkerDirectory, revokeDevice, setPin } from '../../../server/kernel/devices';
import { createTemplate, getDocument, myDocuments, readLink } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentPrivacy } from '../../../server/kernel/documents/privacy';
import { type Id, newId } from '../../../server/kernel/ids';
import { inbox } from '../../../server/kernel/inbox';
import { forYouNow } from '../../../server/kernel/nav';
import { myNotifications } from '../../../server/kernel/notifications';
import { drainOutbox } from '../../../server/kernel/outbox';
import { approveDisposal, executeDisposal, proposeDisposal, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createEstablishment, getLegalEntity } from '../../../server/kernel/structure';
import { completeTask, taskDetail } from '../../../server/kernel/tasks';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import deskRequestRoute from '../../../server/api/huvela/ui/services/desk/requests/[id]/index.get';
import kioskOpenRoute from '../../../server/api/huvela/ui/services/kiosk/open.post';
import kioskSubmitRoute from '../../../server/api/huvela/ui/services/kiosk/submit.post';
import {
  type TestContext, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, testLegalEntities,
} from '../../support';

const NOW = Instant.parse('2026-11-16T13:00:00Z');
const day = (text: string) => LocalDate.parse(text);
const PERSON: PermissionCode[] = ['huvela.self.use', 'huvela.services.for_me'];
// An agent of a Service of a sensitive class also holds its class Permission (a Grant alone never exposes it).
const AGENT: PermissionCode[] = [...PERSON, 'huvela.services.handle', 'huvela.payroll_financial.read'];
const CONFIGURE: PermissionCode[] = ['huvela.services.configure'];

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('documents', documentDefaults));
  cleanups.push(registerProcessingDeclarations([
    ...documentPrivacy.map(declaration => ({ module: 'documents', declaration })),
    ...servicesPrivacy.map(declaration => ({ module: 'services', declaration })),
  ]));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const text = (pt: string) => ({ 'pt-br': pt, 'en': pt, 'es': pt });

/** A form with a free-text question, a choice and an item about someone else. */
const FORM: ServiceTerms['form'] = [
  { id: 'details', type: 'text', text: text('O que aconteceu?') },
  { id: 'topic', type: 'single_choice', text: text('Assunto'), options: [{ id: 'salary', text: text('Salário') }, { id: 'other', text: text('Outro') }] },
  { id: 'colleague', type: 'text', text: text('Quem mais está envolvido?'), required: false, otherParty: true },
];

async function world() {
  const clock = manualClock(NOW);
  const t = await createTestContext({ clock });
  const [first, second] = await testLegalEntities(t, 2);
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: first!, start: day('2022-03-01'), ...input });
  const supervisor = add('Rui Supervisor');
  const people = {
    supervisor,
    joao: add('João Lima', { managerId: supervisor.relationshipId }),
    maria: add('Maria Souza'),
    caio: add('Caio Lins', { legalEntityId: second! }),
    ana: add('Ana Agente'),
    bia: add('Bia Agente'),
    leo: add('Leo Sem Login'),
  };
  const users = new Map<string, TestContext>();
  const user = async (key: keyof typeof people, permissions: PermissionCode[] = PERSON) => {
    const id = `user-${key}-${permissions.length}`;
    const found = users.get(id);
    if (found) return found;
    const context = await t.asUser({ id }, { permissions });
    await linkFor(t, context, people[key].personId);
    users.set(id, context);
    return context;
  };
  const hr = await t.asUser({ id: 'user-configure' }, { permissions: CONFIGURE });
  // The Desk's profile: its holders are its agents (key 1); the Grant's classes are key 2.
  const ana = await user('ana', AGENT);
  const grant = await grantFor(t, ana, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'], legalEntityIds: [first!] });
  const profile = grant.profile.key;
  await saveDesk(hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [profile] });
  await saveDesk(hr.ctx, { key: 'relations', name: 'Relações', profiles: [profile], members: [people.ana.personId] });
  return { t, clock, first: first!, second: second!, people, user, hr, ana, profile };
}

type World = Awaited<ReturnType<typeof world>>;

/** Creates, sets and publishes a Desk Service; returns its key. */
async function service(w: World, code: string, terms: Partial<ServiceTerms> & Record<string, unknown> = {}, desk = 'hr') {
  const key = `services.${code}`;
  await saveServiceDraft(w.hr.ctx, { key, terms: { form: FORM, ...terms } });
  await setServiceSettings(w.hr.ctx, { key, labels: { 'pt-br': `Serviço ${code}` }, deskKey: desk, category: 'other' }, { expectedVersion: 1 });
  await publishService(w.hr.ctx, { key }, { expectedVersion: 2 });
  return key;
}

const ANSWERS = { details: 'Meu recibo veio sem as horas extras.', topic: 'salary', colleague: 'O colega do turno da noite' };

it('only opens kiosk services for the PIN-identified worker and keeps their history separate', async () => {
  const w = await world();
  const entity = await getLegalEntity(w.t.ctx, { id: w.first });
  const site = await createEstablishment(w.t.ctx, {
    legalEntityId: w.first, registrationNumber: entity.taxId, headOffice: true, openedOn: day('2020-01-01'), name: 'Plant', subdivision: 'Lisboa',
  });
  const credentials = { code: 'PLANT-01', pin: '940617' };
  const other = { code: 'PLANT-02', pin: '715480' };
  const unregister = registerWorkerDirectory({
    find: (_ctx, input) => Promise.resolve(input.identifier === credentials.code ? w.people.leo : input.identifier === other.code ? w.people.maria : null),
  });
  try {
    const pinAdmin = await w.t.asUser({ id: 'pin-admin' }, { permissions: ['huvela.devices.manage'] });
    await grantFor(w.t, pinAdmin, { capabilities: ['huvela.devices.manage'], dataClasses: ['directory'] });
    const enrolled = await enrolDevice(w.t.ctx, { name: 'Plant kiosk', establishmentId: site.id, kind: 'kiosk', capabilities: ['services.self_service'] });
    const kiosk = await w.t.asMachine({ id: `device:${enrolled.device.id}`, label: enrolled.device.name });
    for (const [worker, person] of [[credentials, w.people.leo], [other, w.people.maria]] as const) {
      const issued = await issuePinCode(pinAdmin.ctx, { personId: person.personId });
      expect(await setPin(kiosk.ctx, { ...worker, oneTimeCode: issued.code })).toMatchObject({ outcome: 'identified' });
    }
    await ensureDefaults(w.t.ctx);
    const editor = await w.t.asUser({ id: 'plant-letter-editor' }, { permissions: ['huvela.templates.manage'] });
    const template = await createTemplate(editor.ctx, { code: 'plant_letter', name: 'Plant letter', title: 'Employment certificate', dataClass: 'employment', body: 'Certificate {{ request.document_number }}' });
    const letter = { templateId: template.id, versionId: template.current!.id };
    const enabled = await service(w, 'at_plant', { kiosk: true, form: FORM.slice(0, 2), issue: 'agent', letterTemplates: { 'pt-br': letter } });
    const disabled = await service(w, 'portal_only');
    await expect(service(w, 'restricted_kiosk', { kiosk: true, restricted: true, form: FORM.slice(0, 2) }, 'relations')).rejects.toMatchObject({
      code: 'domain_rule_violated', details: { rule: 'kiosk_not_allowed' },
    });
    await expect(servicesKiosk.catalog(w.hr.ctx, credentials)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(servicesKiosk.catalog(kiosk.ctx, { ...credentials, pin: '940618' })).resolves.toMatchObject({ outcome: 'refused', reason: 'not_recognised' });
    expect(await servicesKiosk.catalog(kiosk.ctx, credentials)).toMatchObject({ outcome: 'identified', items: [{ key: enabled }] });
    const openScreen = await kiosk.request(kioskOpenRoute, { method: 'POST', body: credentials });
    expect(openScreen.status).toBe(200);
    expect(openScreen.headers.get('Cache-Control')).toBe('private, no-store');
    expect(openScreen.body).toMatchObject({ outcome: 'identified', services: [{ key: enabled }], requests: [] });
    expect(await kiosk.request(kioskSubmitRoute, { method: 'POST', body: { ...credentials, serviceKey: enabled, version: 1, answers: {}, personId: w.people.maria.personId } })).toMatchObject({ status: 400 });
    await expect(servicesKiosk.submit(kiosk.ctx, { ...credentials, serviceKey: disabled, answers: ANSWERS })).rejects.toMatchObject({ code: 'not_found' });
    await expect(servicesKiosk.submit(kiosk.ctx, { ...credentials, serviceKey: enabled, answers: {} })).rejects.toMatchObject({ code: 'invalid_input' });
    const result = await expectAuditEvent(w.t, { action: 'services.request.submitted' }, () => servicesKiosk.submit(kiosk.ctx, {
      ...credentials, serviceKey: enabled, answers: { details: ANSWERS.details, topic: ANSWERS.topic },
    }));
    if (result.outcome !== 'identified') throw new Error('Expected the request to be submitted');
    const { id, protocol } = result.request;
    expect(await deskRequest(w.ana.ctx, { id })).toMatchObject({ origin: 'kiosk', requester: { name: 'Leo Sem Login' }, requesterSignsIn: false });
    await addNote(w.ana.ctx, { id, body: 'Desk eyes only.' });
    await reply(w.ana.ctx, { id, lens: 'desk', body: 'Ready for pickup.' });
    const history = await expectAuditEvent(w.t, { action: 'services.request.kiosk_read' }, () => servicesKiosk.myRequests(kiosk.ctx, credentials));
    expect(history).toMatchObject({ outcome: 'identified', items: [{ protocol, state: 'being_handled', replies: ['Ready for pickup.'] }] });
    expect(JSON.stringify(history)).not.toContain('Desk eyes only.');
    expect(await servicesKiosk.myRequests(kiosk.ctx, other)).toEqual({ outcome: 'identified', items: [] });
    const issued = await issueDocument(w.ana.ctx, { requestId: id, templateVersionId: letter.versionId });
    const withLetter = await servicesKiosk.myRequests(kiosk.ctx, credentials);
    expect(withLetter).toMatchObject({ outcome: 'identified', items: [{ protocol, state: 'resolved', collectLetter: true }] });
    expect(JSON.stringify(withLetter)).not.toContain(issued.kind === 'issued' ? issued.documentId : 'Certificate');
    await expect(servicesKiosk.myRequests(kiosk.ctx, credentials, { idempotencyKey: 'forbidden' })).rejects.toMatchObject({ code: 'invalid_input' });
    await revokeDevice(w.t.ctx, { deviceId: enrolled.device.id, reason: 'Replaced' });
    await expect(servicesKiosk.myRequests(kiosk.ctx, credentials)).rejects.toMatchObject({ code: 'no_permission' });
  }
  finally {
    unregister();
  }
});

it('reports only non-restricted requests and suppresses small cohorts without returning their count', async () => {
  const w = await world();
  const reader = await w.t.asUser({ id: 'services-reader' }, { permissions: ['huvela.services.report'] });
  const input = { measure: 'volume', by: 'service', period: { from: day('2026-11-01'), to: day('2026-11-30') } } as const;
  await expect(report(w.hr.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
  await expect(report(reader.ctx, { ...input, period: { from: input.period.to, to: input.period.from } })).rejects.toMatchObject({ code: 'invalid_input' });
  const visible = await service(w, 'regular');
  const small = await service(w, 'small');
  const restricted = await service(w, 'confidential', { restricted: true }, 'relations');
  for (const key of [visible, small, restricted]) {
    for (const person of key === small ? ['joao'] as const : ['joao', 'maria', 'caio', 'bia', 'leo'] as const) {
      await submit((await w.user(person)).ctx, { serviceKey: key, answers: ANSWERS });
    }
  }
  expect((await report(reader.ctx, input)).rows).toEqual([
    expect.objectContaining({ key: visible, state: 'visible', value: 5 }),
    expect.objectContaining({ key: small, state: 'suppressed', value: null }),
  ]);

  expect((await catalogue(reader.ctx, {})).releasedCells).toContainEqual(expect.objectContaining({ code: 'services.volume' }));
  w.clock.set(Instant.parse('2026-12-01T13:00:00Z'));
  const board = { code: 'services.insights', on: input.period.to };
  const volume = (await evaluateBoard(reader.ctx, board)).tiles.find(tile => tile.key === 'volume');
  expect(volume).toMatchObject({ kind: 'released', cells: { cells: [
    { coordinates: { service: 'Serviço regular' }, state: 'value', value: 5 },
    { coordinates: { service: 'Serviço small' }, state: 'suppressed', value: null },
  ] } });
  const scoped = await evaluateBoard(reader.ctx, { ...board, scope: { kind: 'unit', id: 'arbitrary-unit' } });
  expect(scoped.tiles).toHaveLength(10);
  expect(scoped.tiles.every(tile => tile.kind === 'error' && tile.error.code === 'unsupported')).toBe(true);
});

it('disposes a terminal request without deleting the same person’s live request or changing aggregate volume', async () => {
  const w = await world();
  const privacyOfficer = await w.t.asUser({ id: 'privacy' }, { permissions: ['huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.services.report'] });
  const key = await service(w, 'retention');
  const worker = await w.user('joao');
  const ended = await submit(worker.ctx, { serviceKey: key, answers: ANSWERS });
  await cancel(worker.ctx, { id: ended.id, lens: 'requester' });
  const live = await submit(worker.ctx, { serviceKey: key, answers: ANSWERS });
  for (const person of ['maria', 'caio', 'bia'] as const) await submit((await w.user(person)).ctx, { serviceKey: key, answers: ANSWERS });
  w.clock.set(Instant.parse('2031-11-15T13:00:00Z'));
  expect(await proposeDisposal(privacyOfficer.ctx, {})).toBeNull();
  w.clock.set(Instant.parse('2031-11-16T13:00:00Z'));
  const batch = await proposeDisposal(privacyOfficer.ctx, {});
  expect(batch?.clockedItems).toMatchObject([{ item: { id: ended.id }, dueOn: '2031-11-16' }]);
  await approveDisposal(privacyOfficer.ctx, { batchId: batch!.id }, { expectedVersion: batch!.version });
  await expectAuditEvent(w.t, { action: 'services.request.disposed' }, () => executeDisposal(privacyOfficer.ctx, { batchId: batch!.id }));
  await expect(myRequest(worker.ctx, { id: ended.id })).rejects.toMatchObject({ code: 'not_found' });
  expect(await myRequest(worker.ctx, { id: live.id })).toMatchObject({ id: live.id });
  expect((await report(privacyOfficer.ctx, { by: 'service', measure: 'volume', period: { from: day('2026-11-01'), to: day('2026-11-30') } })).rows)
    .toEqual([expect.objectContaining({ key, value: 5 })]);
});

it('expires only the current draft revision at its own deadline and audits deletion', async () => {
  const w = await world();
  const key = await service(w, 'draft_expiry');
  const worker = await w.user('joao');
  const first = await saveDraft(worker.ctx, { serviceKey: key, answers: ANSWERS });
  w.clock.set(Instant.parse('2026-11-17T13:00:00Z'));
  const changed = await saveDraft(worker.ctx, { serviceKey: key, answers: ANSWERS }, { expectedVersion: first.version });
  w.clock.set(first.expiresAt);
  await runDue(w.t.ctx);
  expect((await serviceForm(worker.ctx, { key })).draft?.version).toBe(changed.version);
  w.clock.set(changed.expiresAt);
  await expectAuditEvent(w.t, { action: 'services.draft.expired' }, () => runDue(w.t.ctx));
  expect((await serviceForm(worker.ctx, { key })).draft).toBeNull();
});

it('counts only eligible catalogue misses, suppresses low counts and purges the tally after 90 days', async () => {
  const w = await world();
  const worker = await w.user('joao');
  const reader = await w.t.asUser({ id: 'services-reader' }, { permissions: ['huvela.services.report'] });
  for (const text of ['bícicleta', 'BICICLETA', 'João Lima', 'João Lima', 'João Lima', '1234']) await catalogSearch(worker.ctx, { text });
  expect(await recentSearchMisses(reader.ctx, {})).toEqual([]);
  await catalogSearch(worker.ctx, { text: 'bicicleta' });
  expect(await recentSearchMisses(reader.ctx, {})).toEqual([{ term: 'bicicleta', count: 3 }]);
  w.clock.set(Instant.parse('2027-02-14T13:00:00Z'));
  await expectAuditEvent(w.t, { action: 'services.search_miss.purged' }, () => runDue(w.t.ctx));
  expect(await recentSearchMisses(reader.ctx, {})).toEqual([]);
});

describe('Attachments and letters', () => {
  it('follows the request and message restrictions on reads and download links', async () => {
    const w = await world();
    await saveDesk(w.hr.ctx, { key: 'relations', name: 'Relações', profiles: [w.profile], members: [w.people.ana.personId], leads: [w.people.ana.personId] }, { expectedVersion: 1 });
    const key = await service(w, 'attachments', { restricted: true, attachments: { maxFiles: 1, maxBytes: 1024 } }, 'relations');
    const joao = await w.user('joao');
    const other = await w.user('maria', ['huvela.self.use', 'huvela.documents.view']);
    const file = { name: 'evidence.pdf', bytes: new TextEncoder().encode('%PDF-1.7\n%%EOF') };
    await ensureDefaults(w.t.ctx);
    await expect(submit(joao.ctx, { serviceKey: key, answers: ANSWERS, attachments: [file, file] })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'attachment_limit' } });
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS, attachments: [file] });
    const [intake] = (await myRequest(joao.ctx, { id: opened.id })).attachments;
    expect(intake).toBeDefined();
    await expectAuditEvent(w.t, { action: 'services.request.attachments_stored' }, () => reply(w.ana.ctx, { id: opened.id, lens: 'desk', body: 'A file for you', attachments: [file] }));
    const [message] = (await myRequest(joao.ctx, { id: opened.id })).messages;
    const [attachment] = message!.attachments;
    await expect(getDocument(other.ctx, { id: attachment!.documentId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(other.ctx, { versionId: attachment!.versionId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(joao.ctx, { versionId: attachment!.versionId })).resolves.toBeDefined();
    expect((await myDocuments(joao.ctx, {})).documents).toEqual([]);
    await withhold(w.ana.ctx, { id: opened.id, messageId: message!.id, reason: 'Wrong file' });
    await expect(readLink(joao.ctx, { versionId: attachment!.versionId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(w.ana.ctx, { versionId: attachment!.versionId })).resolves.toBeDefined();
    expect((await myRequest(joao.ctx, { id: opened.id })).attachments).toEqual([intake]);
  });

  it('previews, issues and looks up a numbered letter, and automatically resolves only when all fields are safe and known', async () => {
    const w = await world();
    await ensureDefaults(w.t.ctx);
    const editor = await w.t.asUser({ id: 'letter-editor' }, { permissions: ['huvela.templates.manage'] });
    const template = async (code: string, body: string) => {
      const created = await createTemplate(editor.ctx, { code, name: code, title: 'Employment certificate', dataClass: 'employment', body });
      return { templateId: created.id, versionId: created.current!.id };
    };
    const good = await template('certificate', '{{ person.name }} · {{ request.choice.topic }} · {{ request.document_number }} · {{ signatory.name }}');
    const incomplete = await template('incomplete_certificate', '{{ employment.weekly_hours }} · {{ request.document_number }}');
    const unsafe = await template('unsafe_certificate', '{{ request.choice.details }} · {{ request.document_number }}');
    await expectAuditEvent(w.t, { action: 'services.letter_issuer.configured' }, () => setLetterIssuer(w.hr.ctx, { legalEntityId: w.first, locale: 'pt-br', name: 'Sofia do RH', title: 'RH' }, { expectedVersion: 0 }));
    const joao = await w.user('joao');
    const agentKey = await service(w, 'agent_letter', { issue: 'agent', letterTemplates: { 'pt-br': good } });
    const autoKey = await service(w, 'auto_letter', { issue: 'automatic', letterTemplates: { 'pt-br': good } });
    const missingKey = await service(w, 'missing_letter', { issue: 'automatic', letterTemplates: { 'pt-br': incomplete } });
    const unsafeKey = await service(w, 'unsafe_letter', { issue: 'automatic', letterTemplates: { 'pt-br': unsafe } });
    const opened = await submit(joao.ctx, { serviceKey: agentKey, answers: ANSWERS });
    const input = { requestId: opened.id, templateVersionId: good.versionId };
    await expect(issueDocument(joao.ctx, input)).rejects.toMatchObject({ code: 'not_found' });
    await expect(issueDocument(w.ana.ctx, input, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await issueDocument(w.ana.ctx, { ...input, preview: true })).toMatchObject({ kind: 'preview', html: expect.stringContaining('João Lima · Salário · — · Sofia do RH') });
    expect((await myDocuments(joao.ctx, {})).documents).toEqual([]);
    const issued = await expectAuditEvent(w.t, { action: 'services.document.issued' }, () => issueDocument(w.ana.ctx, input));
    expect(issued).toMatchObject({ kind: 'issued', number: 'HR-2026/000001' });
    const number = 'HR-2026/000001';
    await expect(lookupIssuedDocument(joao.ctx, { number })).rejects.toMatchObject({ code: 'not_found' });
    expect(await lookupIssuedDocument(w.ana.ctx, { number })).toMatchObject({ requestId: opened.id, number });
    expect((await myRequest(joao.ctx, { id: opened.id })).messages).toMatchObject([{ issuedLetter: { number } }]);
    const automatic = await submit(joao.ctx, { serviceKey: autoKey, answers: ANSWERS });
    expect(automatic.state).toBe('resolved');
    expect(await deskRequest(w.ana.ctx, { id: automatic.id })).toMatchObject({ resolutionCode: 'done' });
    expect((await myDocuments(joao.ctx, {})).documents).toHaveLength(2);
    const failed = await submit(joao.ctx, { serviceKey: missingKey, answers: ANSWERS });
    expect(failed.state).toBe('open');
    expect(JSON.stringify((await deskRequest(w.ana.ctx, { id: failed.id })).messages)).toContain('employment.weekly_hours');
    expect((await myRequest(joao.ctx, { id: failed.id })).messages).toEqual([]);
    const refused = await submit(joao.ctx, { serviceKey: unsafeKey, answers: ANSWERS });
    expect(refused.state).toBe('open');
    const notes = JSON.stringify((await deskRequest(w.ana.ctx, { id: refused.id })).messages);
    expect(notes).toContain('request.choice.details');
    expect(notes).not.toContain(ANSWERS.details);
    expect((await myDocuments(joao.ctx, {})).documents).toHaveLength(2);
  });
});

describe('Desk handling', () => {
  it('transfers the pinned Service and immediately rechecks the destination Desk and class', async () => {
    const w = await world();
    const from = await service(w, 'general');
    const bia = await w.user('bia', AGENT);
    const payroll = await grantFor(w.t, bia, { capabilities: ['huvela.services.handle'], dataClasses: ['payroll_financial'], legalEntityIds: [w.first] });
    await saveDesk(w.hr.ctx, { key: 'payroll', name: 'Payroll', profiles: [payroll.profile.key], members: [w.people.bia.personId] });
    const to = await service(w, 'payroll', { dataClass: 'payroll_financial', restricted: true }, 'payroll');
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: from, answers: ANSWERS });
    const documentId = newId();
    await w.t.db.insert(servicesRequestAttachment).values({ organizationId: w.t.organization.id, requestId: opened.id, documentId, dataClass: 'employment' });
    await expect(transfer(w.ana.ctx, { id: opened.id, serviceKey: to }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(w.t, { action: 'services.request.transferred' }, () => transfer(w.ana.ctx, { id: opened.id, serviceKey: to }));
    await expect(deskRequest(w.ana.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await deskRequest(bia.ctx, { id: opened.id })).toMatchObject({ serviceKey: to, restricted: true, assignee: null });
    expect(await myRequest(joao.ctx, { id: opened.id })).toMatchObject({ protocol: opened.protocol, serviceKey: to });
    expect(await w.t.db.select().from(servicesRequestAttachment)).toContainEqual(expect.objectContaining({ documentId, dataClass: 'payroll_financial' }));
  });

  it('withholds a Reply without rewriting it; a duplicate closes without moving the thread', async () => {
    const w = await world();
    await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile], leads: [w.people.ana.personId] }, { expectedVersion: 1 });
    const key = await service(w, 'handling');
    const joao = await w.user('joao');
    const one = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const two = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const body = 'A reply to keep out of the requester lens';
    await reply(w.ana.ctx, { id: one.id, lens: 'desk', body });
    const message = (await deskRequest(w.ana.ctx, { id: one.id })).messages.find(item => item.body === body)!;
    await expectAuditEvent(w.t, { action: 'services.request.withheld' }, () => withhold(w.ana.ctx, { id: one.id, messageId: message.id, reason: 'Wrong recipient' }));
    expect(JSON.stringify(await myRequest(joao.ctx, { id: one.id }))).not.toContain(body);
    expect((await deskRequest(w.ana.ctx, { id: one.id })).messages).toContainEqual(expect.objectContaining({ id: message.id, body }));
    await expectAuditEvent(w.t, { action: 'services.request.duplicated' }, () => markDuplicate(w.ana.ctx, { id: one.id, survivorId: two.id }));
    expect(await myRequest(joao.ctx, { id: one.id })).toMatchObject({ state: 'closed', canReopen: false });
    expect((await deskRequest(w.ana.ctx, { id: two.id })).messages).not.toContainEqual(expect.objectContaining({ id: message.id }));
    expect((await myRequest(joao.ctx, { id: two.id })).messages).toContainEqual(expect.objectContaining({ relatedRequest: { href: `/huvela/me/requests/${one.id}`, protocol: one.protocol } }));
  });

  it('puts only an explicit question in a Task and files the answer as an Internal Note', async () => {
    const w = await world();
    const key = await service(w, 'opinions');
    const joao = await w.user('joao');
    const maria = await w.user('maria', [...PERSON, 'huvela.tasks.use']);
    await w.user('supervisor');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const question = 'Is the form still printed?';
    await expect(askOpinion(w.ana.ctx, { id: opened.id, personId: w.people.supervisor.personId, question })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const item = await askOpinion(w.ana.ctx, { id: opened.id, personId: w.people.maria.personId, question });
    const task = await taskDetail(maria.ctx, { taskId: item.taskId });
    expect(task.description).toBe(question);
    expect(JSON.stringify(task)).not.toContain(opened.id);
    expect(JSON.stringify(task)).not.toContain(ANSWERS.details);
    expect((await inbox(maria.ctx, {})).items).toContainEqual(expect.objectContaining({ source: 'tasks.pending_tasks', sourceId: item.taskId }));
    await expect(deskRequest(maria.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'not_found' });
    const note = 'Yes, the printed form is still available.';
    await completeTask(maria.ctx, { taskId: item.taskId, evidence: { kind: 'confirmation', confirmed: true, note } });
    await drainOutbox(w.t.ctx);
    expect(await deskRequest(w.ana.ctx, { id: opened.id })).toMatchObject({ state: 'open', messages: [expect.objectContaining({ kind: 'internal_note', body: note })] });
    expect(JSON.stringify(await myRequest(joao.ctx, { id: opened.id }))).not.toContain(note);
  });

  it('shows only the protocol in the requester’s Inbox and For you now, and removes the item after a reply', async () => {
    const w = await world();
    const key = await service(w, 'confidential_waiting', { restricted: true }, 'relations');
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    await askRequester(w.ana.ctx, { id: opened.id, body: 'Private question' });
    const source = 'services.waiting_requester';
    const item = (await inbox(joao.ctx, {})).items.find(entry => entry.source === source);
    expect(item).toMatchObject({ params: { protocol: opened.protocol }, link: `/huvela/me/requests/${opened.id}` });
    expect(JSON.stringify(item)).not.toMatch(/confidential_waiting|Private question/);
    expect((await forYouNow(joao.ctx))?.items).toContainEqual(expect.objectContaining({ source, title: { key: 'huvela.services.handling.waiting', params: { protocol: opened.protocol } } }));
    expect((await inbox(w.ana.ctx, {})).items.some(entry => entry.source === source)).toBe(false);
    await reply(joao.ctx, { id: opened.id, lens: 'requester', body: 'Here is the answer.' });
    expect((await inbox(joao.ctx, {})).items.some(entry => entry.source === source)).toBe(false);
  });

  it('keeps a request at the Desk without consent and hands it to the real Ethics channel with consent', async () => {
    const w = await world();
    const key = await service(w, 'ethics_referral', { restricted: true }, 'relations');
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const handler = await w.t.asUser({ id: 'ethics-handler' }, { permissions: ['huvela.ethics.handle'] });
    const address = 'ethics@example.invalid';
    await saveEthicsChannel(handler.ctx, { receiving: true, address });
    expect(await referToEthics(w.ana.ctx, { id: opened.id, shareReporter: false })).toEqual({ status: 'channel_only', address });
    expect(await listEthicsReferrals(handler.ctx, {})).toEqual({ items: [] });
    const result = await referToEthics(w.ana.ctx, { id: opened.id, shareReporter: true });
    if (result.status !== 'referred') throw new Error('Expected an Ethics Referral');
    expect(await getEthicsReferral(handler.ctx, { id: result.referralId })).toMatchObject({ sourceArea: 'services',
      sourceRecord: { kind: 'service_request', id: opened.id }, reporterShared: true, text: null });
    expect(await deskRequest(w.ana.ctx, { id: opened.id })).toMatchObject({ state: 'resolved', resolutionCode: 'referred' });
  });
});

describe('service levels and resolution cycles', () => {
  it('sends due, missed and escalation notices only to eligible recipients and records the breach', async () => {
    const w = await world();
    await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile], leads: [w.people.ana.personId] }, { expectedVersion: 1 });
    await setDeskLevelSettings(w.hr.ctx, { deskKey: 'hr', legalEntityId: w.first, escalationPersonId: w.people.ana.personId, escalationDays: 1 });
    const serviceKey = await service(w, 'escalation', { targets: { firstResponseDays: null, resolutionDays: 1 } });
    const requester = await w.user('joao');
    const { id } = await submit(requester.ctx, { serviceKey, answers: ANSWERS });
    w.clock.set(Instant.parse('2026-11-17T10:00Z'));
    await runDue(w.t.ctx);
    w.clock.set(Instant.parse('2026-11-18T10:00Z'));
    await expectAuditEvent(w.t, { action: 'services.request.target_missed' }, () => runDue(w.t.ctx));
    w.clock.set(Instant.parse('2026-11-19T10:00Z'));
    await runDue(w.t.ctx);
    const notices = (await myNotifications(w.ana.ctx, {})).items;
    expect(notices.map(({ type }) => type).filter(type => type.startsWith('services.target_')).sort())
      .toEqual(['services.target_due', 'services.target_escalated', 'services.target_missed']);
    expect((await deskRequest(w.ana.ctx, { id })).events.filter(event => event.kind === 'target_missed')).toHaveLength(1);
    expect((await myNotifications(requester.ctx, {})).items.map(({ type }) => type)).not.toContain('services.target_missed');
  });

  it('reads due and overdue without a scheduler tick, and does not tell the requester about breaches', async () => {
    const w = await world();
    const serviceKey = await service(w, 'levels', { targets: { firstResponseDays: 1, resolutionDays: 2 } });
    const requester = await w.user('joao');
    const { id, expectedBy } = await submit(requester.ctx, { serviceKey, answers: ANSWERS });
    expect(expectedBy).toBe('2026-11-18');
    w.clock.set(Instant.parse('2026-11-17T10:00Z'));
    expect((await worklist(w.ana.ctx, { view: 'due_today' })).items.map(row => row.id)).toContain(id);
    await askRequester(w.ana.ctx, { id, body: 'Qual foi o mês?' }, { expectedVersion: 1 });
    w.clock.set(Instant.parse('2026-11-19T10:00Z'));
    expect((await worklist(w.ana.ctx, { view: 'overdue' })).items).toEqual([]);
    await reply(requester.ctx, { id, lens: 'requester', body: 'Foi outubro.' }, { expectedVersion: 2 });
    expect((await myRequest(requester.ctx, { id })).expectedBy).toBe('2026-11-20');
    w.clock.set(Instant.parse('2026-11-21T10:00Z'));
    expect((await worklist(w.ana.ctx, { view: 'overdue' })).items.map(row => row.id)).toContain(id);
    expect(await myRequest(requester.ctx, { id })).toMatchObject({ expectedBy: null, stillWorking: true });
  });

  it('rates once per resolution cycle, reopens only within the window, and links a new follow-up', async () => {
    const w = await world();
    const serviceKey = await service(w, 'rated');
    const requester = await w.user('joao');
    const { id } = await submit(requester.ctx, { serviceKey, answers: ANSWERS });
    const closeAnswer = () => ({ id, code: 'answered' as const, body: 'Conferimos o recibo.' });
    await resolve(w.ana.ctx, closeAnswer(), { expectedVersion: 1 });
    await expectAuditEvent(w.t, { action: 'services.request.rated' }, () => rate(requester.ctx, { id, value: 'satisfied' }, { expectedVersion: 2 }));
    await expect(rate(requester.ctx, { id, value: 'satisfied' }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(rate(requester.ctx, { id, value: 'satisfied' }, { expectedVersion: 3 })).rejects.toMatchObject({ details: { rule: 'already_rated' } });
    await expectAuditEvent(w.t, { action: 'services.request.reopened' }, () => reopen(requester.ctx, { id, reason: 'Faltou um detalhe.' }, { expectedVersion: 3 }));
    await resolve(w.ana.ctx, closeAnswer(), { expectedVersion: 4 });
    await rate(requester.ctx, { id, value: 'not_satisfied' }, { expectedVersion: 5 });
    expect((await deskRequest(w.ana.ctx, { id })).rating).toBeNull();
    w.clock.set(Instant.parse('2026-11-24T00:00Z'));
    expect((await myRequest(requester.ctx, { id })).state).toBe('closed');
    await expect(reopen(requester.ctx, { id, reason: 'Mais uma pergunta.' }, { expectedVersion: 6 })).rejects.toMatchObject({ details: { rule: 'reopen_window_closed' } });
    await expectAuditEvent(w.t, { action: 'services.request.closed' }, () => runDue(w.t.ctx));
    const next = await followUp(requester.ctx, { id, answers: ANSWERS }, { expectedVersion: 7 });
    expect(next.id).not.toBe(id);
    expect((await myRequest(requester.ctx, { id: next.id })).followUpOf).toBe(id);
  });
});

describe('Desk Services', () => {
  it('publish an immutable version with the questionnaire form, and refuse what the log refuses', async () => {
    const w = await world();
    const key = await expectAuditEvent(w.t, { action: 'services.desk_service.published' }, () => service(w, 'pay_question', { dataClass: 'payroll_financial' }));
    await expectImmutable(w.t, servicesServiceVersion);
    const joao = await w.user('joao');
    const listed = (await catalog(joao.ctx, {})).categories.flatMap(group => group.services);
    expect(listed.find(item => item.key === key)).toMatchObject({ kind: 'desk', href: `/huvela/me/services/${key}`, labels: { 'pt-br': 'Serviço pay_question' } });
    expect((await serviceForm(joao.ctx, { key })).form.map(item => item.id)).toEqual(['details', 'topic', 'colleague']);

    const refused = async (code: string, terms: Record<string, unknown>, desk = 'hr') => {
      const draftKey = `services.${code}`;
      await saveServiceDraft(w.hr.ctx, { key: draftKey, terms: { form: FORM, ...terms } });
      await setServiceSettings(w.hr.ctx, { key: draftKey, labels: { 'pt-br': 'X' }, deskKey: desk }, { expectedVersion: 1 });
      return publishService(w.hr.ctx, { key: draftKey }, { expectedVersion: 2 }).catch((error: { code: string; details: { rule: string } }) => ({ code: error.code, rule: error.details.rule }));
    };
    expect(await refused('status_pay', { managerSees: 'status', dataClass: 'payroll_financial' })).toEqual({ code: 'domain_rule_violated', rule: 'manager_status_not_allowed' });
    expect(await refused('restricted_open', { restricted: true }, 'hr')).toEqual({ code: 'domain_rule_violated', rule: 'restricted_needs_member_list' });
    expect(await refused('restricted_for', { restricted: true, openers: ['self', 'manager_on_behalf'] }, 'relations')).toEqual({ code: 'domain_rule_violated', rule: 'restricted_manager_on_behalf' });
    await expect(saveServiceDraft(w.hr.ctx, { key: 'services.clinical', terms: { form: FORM, dataClass: 'health_clinical' } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(saveDesk(w.hr.ctx, { key: 'admins', name: 'Admins', profiles: ['administrator'] })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'profile_never_agent' } });
    await expect(saveServiceDraft(joao.ctx, { key: 'services.mine', terms: { form: FORM } })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('keep a request on the version, class and restriction it pinned when a new version is published', async () => {
    const w = await world();
    const key = await service(w, 'question', { dataClass: 'employment' });
    const joao = await w.user('joao');
    const first = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    await saveServiceDraft(w.hr.ctx, { key, terms: { form: [FORM[0]], dataClass: 'payroll_financial' } }, { expectedVersion: 3 });
    await publishService(w.hr.ctx, { key }, { expectedVersion: 4 });
    const second = await submit(joao.ctx, { serviceKey: key, answers: { details: 'Outra dúvida' } });
    const rows = await w.t.db.select().from(servicesRequest);
    const byId = new Map(rows.map(row => [row.id, row]));
    expect(byId.get(first.id)).toMatchObject({ dataClass: 'employment', restricted: false });
    expect(byId.get(second.id)).toMatchObject({ dataClass: 'payroll_financial' });
    expect(byId.get(first.id)!.serviceVersionId).not.toBe(byId.get(second.id)!.serviceVersionId);
    expect((await myRequest(joao.ctx, { id: first.id })).answers.map(item => item.id)).toEqual(['details', 'topic']);
  });
});

describe('opening a request', () => {
  it('pins the version, captures the answers, routes to the Desk and numbers it from one series', async () => {
    const w = await world();
    const pay = await service(w, 'pay', { dataClass: 'payroll_financial' });
    const confidential = await service(w, 'talk', { restricted: true }, 'relations');
    const joao = await w.user('joao');
    const maria = await w.user('maria');
    const one = await expectAuditEvent(w.t, { action: 'services.request.submitted' }, () => submit(joao.ctx, { serviceKey: pay, answers: ANSWERS }, { idempotencyKey: 'open-1' }));
    const again = await submit(joao.ctx, { serviceKey: pay, answers: ANSWERS }, { idempotencyKey: 'open-1' });
    const two = await submit(maria.ctx, { serviceKey: confidential, answers: ANSWERS });
    expect(one).toEqual({ id: expect.any(String), protocol: '2026/000001', expectedBy: null, state: 'open' });
    expect(again.id).toBe(one.id);
    // One series for the Organization, whatever the Desk: no prefix reveals a restricted Desk.
    expect(two.protocol).toBe('2026/000002');
    const desk = await deskRequest(w.ana.ctx, { id: one.id });
    expect(desk).toMatchObject({ origin: 'portal', state: 'open', dataClass: 'payroll_financial', desk: { key: 'hr' }, requester: { name: 'João Lima' } });
    expect(desk.answers.find(item => item.id === 'colleague')).toMatchObject({ answer: 'O colega do turno da noite', otherParty: true });
  });

  it('refuses typed: an unknown Service, a missing answer, an opener the version does not allow', async () => {
    const w = await world();
    const key = await service(w, 'agents_only', { openers: ['agent_only'] });
    const open = await service(w, 'open');
    const joao = await w.user('joao');
    await expect(submit(joao.ctx, { serviceKey: 'services.nothing', answers: {} })).rejects.toMatchObject({ code: 'not_found' });
    await expect(submit(joao.ctx, { serviceKey: open, answers: { topic: 'salary' } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(submit(joao.ctx, { serviceKey: key, answers: ANSWERS })).rejects.toMatchObject({ code: 'not_found' });
    await expect(submit(joao.ctx, { serviceKey: open, answers: ANSWERS, subjectRelationshipId: w.people.maria.relationshipId })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });

  it('lets a manager ask about a report, who does not see it when the version says so', async () => {
    const w = await world();
    const key = await service(w, 'advice', { openers: ['manager_about'], subjectSees: false, restricted: true }, 'relations');
    const supervisor = await w.user('supervisor');
    const joao = await w.user('joao');
    const opened = await submit(supervisor.ctx, { serviceKey: key, answers: ANSWERS, subjectRelationshipId: w.people.joao.relationshipId });
    expect((await myRequest(supervisor.ctx, { id: opened.id })).aboutYou).toBe(false);
    await expect(myRequest(joao.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await myRequests(joao.ctx, { scope: 'open' })).items.filter(item => item.sourceId === 'services.requests')).toEqual([]);
    // Not about someone who is not a current report.
    await expect(submit(supervisor.ctx, { serviceKey: key, answers: ANSWERS, subjectRelationshipId: w.people.maria.relationshipId })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the two lenses', () => {
  it('never give the requester an Internal Note, an other-party item, the hold reason or the resolution code', async () => {
    const w = await world();
    const key = await service(w, 'pay', { dataClass: 'payroll_financial' });
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    await addNote(w.ana.ctx, { id: opened.id, body: 'Conferir com a folha de outubro.' }, { expectedVersion: 1 });
    await reply(w.ana.ctx, { id: opened.id, lens: 'desk', body: 'Estamos verificando.' }, { expectedVersion: 2 });
    await hold(w.ana.ctx, { id: opened.id, reason: 'third_party' }, { expectedVersion: 3 });
    const mine = await myRequest(joao.ctx, { id: opened.id });
    expect(mine.state).toBe('being_handled');
    expect(mine.messages.map(message => message.body)).toEqual(['Estamos verificando.']);
    expect(mine.answers.map(item => item.id)).toEqual(['details', 'topic']);
    expect(JSON.stringify(mine)).not.toContain('third_party');
    expect(JSON.stringify(mine)).not.toContain('Conferir com a folha');
    expect(JSON.stringify(mine)).not.toContain('O colega do turno da noite');
    await resume(w.ana.ctx, { id: opened.id }, { expectedVersion: 4 });
    await resolve(w.ana.ctx, { id: opened.id, code: 'referred', body: 'Encaminhamos à folha.' }, { expectedVersion: 5 });
    const resolved = await myRequest(joao.ctx, { id: opened.id });
    expect(resolved.state).toBe('resolved');
    expect(Object.keys(resolved)).not.toContain('resolutionCode');
    expect(JSON.stringify(resolved)).not.toContain('referred');
    const desk = await deskRequest(w.ana.ctx, { id: opened.id });
    expect(desk).toMatchObject({ state: 'resolved', resolutionCode: 'referred' });
    expect(desk.messages.map(message => message.kind)).toEqual(['internal_note', 'reply', 'reply']);
    // The requester's and the Desk's lists apply the same rule as the detail.
    expect((await deskRequests(w.ana.ctx, { view: 'open' })).items).toEqual([]);
    expect((await myRequests(joao.ctx, { scope: 'closed' })).items.filter(item => item.sourceId === 'services.requests').map(item => item.id)).toEqual([opened.id]);
  });
});

describe('who reads a request through the Desk lens, as data', () => {
  interface Case {
    readonly name: string;
    readonly arrange: (w: World, request: { id: Id; restricted: boolean }) => Promise<TestContext>;
    readonly restricted?: boolean;
    readonly payroll?: boolean;
    readonly reads: boolean;
  }
  const cases: readonly Case[] = [
    { name: 'an agent with both keys', arrange: async w => w.ana, reads: true },
    {
      name: 'a Grant of another profile (no Desk key)',
      arrange: async (w) => {
        const bia = await w.user('bia', AGENT);
        await grantFor(w.t, bia, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'] });
        return bia;
      },
      reads: false,
    },
    {
      name: 'the Desk’s profile without the Service’s class (no Grant key)',
      payroll: true,
      arrange: async (w) => {
        const bia = await w.user('bia', AGENT);
        await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile, (await grantFor(w.t, bia, { capabilities: ['huvela.services.handle'], dataClasses: ['employment'] })).profile.key] }, { expectedVersion: 1 });
        return bia;
      },
      reads: false,
    },
    {
      name: 'a holder whose Grant does not cover the requester’s Legal Entity',
      arrange: async (w) => {
        const bia = await w.user('bia', AGENT);
        const grant = await grantFor(w.t, bia, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'], legalEntityIds: [w.second] });
        await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile, grant.profile.key] }, { expectedVersion: 1 });
        return bia;
      },
      reads: false,
    },
    { name: 'a named member of a restricted Desk', restricted: true, arrange: async w => w.ana, reads: true },
    {
      name: 'a holder of the profile who is not on the restricted Desk’s member list',
      restricted: true,
      arrange: async (w) => {
        const bia = await w.user('bia', AGENT);
        const grant = await grantFor(w.t, bia, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'] });
        await saveDesk(w.hr.ctx, { key: 'relations', name: 'Relações', profiles: [w.profile, grant.profile.key], members: [w.people.ana.personId] }, { expectedVersion: 1 });
        return bia;
      },
      reads: false,
    },
    {
      name: 'an agent who manages the requester (a conflict)',
      arrange: async (w) => {
        const supervisor = await w.user('supervisor', AGENT);
        const grant = await grantFor(w.t, supervisor, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'] });
        await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile, grant.profile.key] }, { expectedVersion: 1 });
        return supervisor;
      },
      reads: false,
    },
    {
      name: 'an administrator with every Host Permission and a Grant over everyone',
      arrange: async (w) => {
        const admin = await w.t.asUser({ id: 'user-admin' }, { permissions: 'all' });
        await grantFor(w.t, admin, { capabilities: ['huvela.services.handle', 'huvela.people.view'] });
        return admin;
      },
      reads: false,
    },
    {
      name: 'break-glass over the Desk’s own profile',
      arrange: async (w) => {
        const bia = await w.user('bia', [...AGENT, 'huvela.access.break_glass']);
        const grant = await grantFor(w.t, w.ana, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'payroll_financial'] });
        await openBreakGlass(bia.ctx, { reason: 'Emergência sem agente disponível', profileId: grant.profile.id });
        await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile, grant.profile.key] }, { expectedVersion: 1 });
        return bia;
      },
      reads: false,
    },
  ];

  it.each(cases)('$name', async (item) => {
    const w = await world();
    const key = await service(w, 'case', { dataClass: item.payroll ? 'payroll_financial' : 'employment', restricted: item.restricted ?? false }, item.restricted ? 'relations' : 'hr');
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const viewer = await item.arrange(w, { id: opened.id, restricted: item.restricted ?? false });
    const listed = await deskRequests(viewer.ctx, { view: 'open' }).then(list => list.items.map(row => row.id), () => [] as string[]);
    if (item.reads) {
      expect((await deskRequest(viewer.ctx, { id: opened.id })).id).toBe(opened.id);
      expect(listed).toEqual([opened.id]);
    }
    else {
      await expect(deskRequest(viewer.ctx, { id: opened.id })).rejects.toMatchObject({ code: expect.stringMatching(/^(not_found|no_permission)$/) });
      expect(listed).toEqual([]);
      await expect(reply(viewer.ctx, { id: opened.id, lens: 'desk', body: 'Olá' })).rejects.toMatchObject({ code: expect.stringMatching(/^(not_found|no_permission)$/) });
    }
  });

  it('keeps an agent’s own request out of their Desk lens; they read it as its requester', async () => {
    const w = await world();
    const key = await service(w, 'own');
    const own = await submit(w.ana.ctx, { serviceKey: key, answers: ANSWERS });
    await expect(deskRequest(w.ana.ctx, { id: own.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await myRequest(w.ana.ctx, { id: own.id })).protocol).toBe(own.protocol);
  });
});

describe('Messages, states and notifications', () => {
  it('waits for the requester, notifies them neutrally, and reopens when they answer', async () => {
    const w = await world();
    const key = await service(w, 'talk');
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    await askRequester(w.ana.ctx, { id: opened.id, body: 'Qual é o mês do recibo?' }, { expectedVersion: 1 });
    const waiting = (await myRequests(joao.ctx, { scope: 'open' })).items.find(item => item.id === opened.id);
    expect(waiting).toMatchObject({ state: 'waiting_for_you', waitingForYou: true, reference: opened.protocol });
    const notices = await myNotifications(joao.ctx, {});
    const types = notices.items.map(item => item.type);
    expect(types).toEqual(expect.arrayContaining(['services.waiting_for_you', 'services.request_received']));
    expect(JSON.stringify(notices)).not.toContain('Qual é o mês do recibo?');
    await reply(joao.ctx, { id: opened.id, lens: 'requester', body: 'Outubro.' }, { expectedVersion: 2 });
    expect((await deskRequest(w.ana.ctx, { id: opened.id })).state).toBe('open');
    // Version conflicts and states.
    await expect(reply(joao.ctx, { id: opened.id, lens: 'requester', body: 'De novo' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(reply(joao.ctx, { id: opened.id, lens: 'requester', body: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
    await cancel(joao.ctx, { id: opened.id, lens: 'requester' });
    await expect(reply(joao.ctx, { id: opened.id, lens: 'requester', body: 'Oi' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(cancel(w.ana.ctx, { id: opened.id, lens: 'desk', reason: null })).rejects.toMatchObject({ code: expect.stringMatching(/^(invalid_input|domain_rule_violated)$/) });
    await expectImmutable(w.t, servicesMessage);
    await expectImmutable(w.t, servicesRequestEvent);
  });

  it('lists a restricted request in My requests as confidential, with its protocol only', async () => {
    const w = await world();
    const key = await service(w, 'confidential', { restricted: true }, 'relations');
    const maria = await w.user('maria');
    const opened = await submit(maria.ctx, { serviceKey: key, answers: ANSWERS });
    const row = (await myRequests(maria.ctx, { scope: 'open' })).items.find(item => item.id === opened.id);
    expect(row).toMatchObject({ restricted: true, kind: null, title: { params: { reference: opened.protocol } } });
  });
});

describe('assisted intake', () => {
  it('records a request for a person with no Host User, keeps the Reply in To tell until it was given', async () => {
    const w = await world();
    const key = await service(w, 'counter', { openers: ['self', 'agent_on_behalf'] });
    const opened = await submit(w.ana.ctx, { serviceKey: key, answers: ANSWERS, onBehalfOfRelationshipId: w.people.leo.relationshipId, channel: 'counter' });
    const first = await deskRequest(w.ana.ctx, { id: opened.id });
    expect(first).toMatchObject({ origin: 'counter', requester: { name: 'Leo Sem Login' }, openedBy: { name: 'Ana Agente' }, requesterSignsIn: false });
    await reply(w.ana.ctx, { id: opened.id, lens: 'desk', body: 'Seu pedido foi registrado.' }, { expectedVersion: first.version });
    const toTell = await deskRequests(w.ana.ctx, { view: 'to_tell' });
    expect(toTell.items).toMatchObject([{ id: opened.id, toTell: 1 }]);
    const message = (await deskRequest(w.ana.ctx, { id: opened.id })).messages.find(item => item.kind === 'reply')!;
    await recordDelivery(w.ana.ctx, { id: opened.id, messageId: message.id, method: 'phone', outcome: 'attempted' });
    await recordDelivery(w.ana.ctx, { id: opened.id, messageId: message.id, method: 'printed', outcome: 'delivered' });
    expect((await deskRequests(w.ana.ctx, { view: 'to_tell' })).items).toHaveLength(1);
    await expectAuditEvent(w.t, { action: 'services.message.delivery_recorded' }, () => recordDelivery(w.ana.ctx, { id: opened.id, messageId: message.id, method: 'in_person', outcome: 'delivered' }));
    expect((await deskRequests(w.ana.ctx, { view: 'to_tell' })).items).toEqual([]);
    // An agent cannot take a request for someone their Grant does not cover, nor for themself.
    await expect(submit(w.ana.ctx, { serviceKey: key, answers: ANSWERS, onBehalfOfRelationshipId: w.people.caio.relationshipId, channel: 'phone' })).rejects.toMatchObject({ code: 'no_access' });
    await expect(submit(w.ana.ctx, { serviceKey: key, answers: ANSWERS, onBehalfOfRelationshipId: w.people.ana.relationshipId, channel: 'phone' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });
});

describe('approval before work', () => {
  it('branches on the Service key string and applies the decision without releasing the stream', async () => {
    const w = await world();
    const key = await service(w, 'route_parking', { approval: 'before_work' });
    const defaultKey = await service(w, 'route_other', { approval: 'before_work' });
    const approvers = await w.t.asUser({ id: 'route-admin' }, { permissions: ['huvela.approvals.manage'] });
    const maria = await w.user('maria', [...PERSON, 'huvela.approvals.decide']);
    const supervisor = await w.user('supervisor', [...PERSON, 'huvela.approvals.decide']);
    await publishRouteVariant(approvers.ctx, {
      requestType: 'services.service_approval', name: 'Parking permits', conditions: [{ fact: 'service_key', operator: 'eq', value: key }],
      definition: {
        stages: [{ key: 'parking', approvers: [{ kind: 'person', personId: w.people.maria.personId }], quorum: { kind: 'any' } }],
        fallback: { kind: 'line_manager', level: 1 },
      },
    }, { expectedVersion: 0 });
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    const other = await submit(joao.ctx, { serviceKey: defaultKey, answers: ANSWERS });
    const caseId = (await deskRequest(w.ana.ctx, { id: opened.id })).approvalCaseId!;
    const otherCase = (await deskRequest(w.ana.ctx, { id: other.id })).approvalCaseId!;
    const seats = await pendingApprovals(maria.ctx, {});
    expect(seats.map(item => item.caseId)).toEqual([caseId]);
    expect((await pendingApprovals(supervisor.ctx, {})).map(item => item.caseId)).toEqual([otherCase]);
    expect(JSON.stringify(seats)).not.toContain(ANSWERS.details);
    await expectAuditEvent(w.t, { action: 'services.request.approved' }, () => decideCase(maria.ctx, { caseId, outcome: 'approved' }));
    expect(await deskRequest(w.ana.ctx, { id: opened.id })).toMatchObject({ state: 'open', resolutionCode: null });
    await decideCase(supervisor.ctx, { caseId: otherCase, outcome: 'rejected', comment: 'Permit not available' });
    expect(await deskRequest(w.ana.ctx, { id: other.id })).toMatchObject({ state: 'resolved', resolutionCode: 'declined' });
  });

  it('opens an Approval Case and holds the request; the Desk cannot resume it by hand; cancelling cancels the case', async () => {
    const w = await world();
    const key = await service(w, 'parking', { approval: 'before_work' });
    const joao = await w.user('joao');
    const opened = await submit(joao.ctx, { serviceKey: key, answers: ANSWERS });
    expect(opened.state).toBe('on_hold');
    const desk = await deskRequest(w.ana.ctx, { id: opened.id });
    expect(desk).toMatchObject({ holdReason: 'approval', approvalCaseId: expect.any(String) });
    await expect(resume(w.ana.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await cancel(joao.ctx, { id: opened.id, lens: 'requester' });
    expect((await myRequest(joao.ctx, { id: opened.id })).state).toBe('cancelled');
  });
});

/** A request about a person in a matrix Organization, taken by the arranging user (every Permission, a Grant over everyone). */
async function openServiceForTest(t: TestContext, relationshipId: Id) {
  await saveDesk(t.ctx, { key: 'hr', name: 'Central de RH', profiles: ['hr_generalist'] });
  await saveServiceDraft(t.ctx, { key: 'services.matrix', terms: { form: FORM, openers: ['agent_on_behalf'] } });
  await setServiceSettings(t.ctx, { key: 'services.matrix', labels: { 'pt-br': 'Matriz' }, deskKey: 'hr' });
  await publishService(t.ctx, { key: 'services.matrix' });
  return submit(t.ctx, { serviceKey: 'services.matrix', answers: ANSWERS, onBehalfOfRelationshipId: relationshipId, channel: 'paper' });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/services/desk/requests/[id]',
  route: deskRequestRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Matriz Pessoa', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    const opened = await openServiceForTest(t, person.relationshipId);
    return { params: { id: opened.id } };
  },
});
