/**
 * Consent records an area owns, and Subject Locators, through the governance entry point (ADR
 * 0072): a consent recorded by staff with an evidence Document and the text version under the
 * owning area's capability, refused under another; the guardian; the means waiting for the Host;
 * withdrawal and expiry each publishing their event once; the renewal after an expiry; a locator
 * finding a contact-only record; typed errors and audit events. The Acceptance path is covered by
 * `governance.test.ts`.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaults } from '../../../server/areas/governance/defaults';
import { privacy } from '../../../server/areas/governance/privacy';
import {
  listConsents, locateSubject, recordConsent, registerConsentPurpose, registerSubjectLocator, withdrawConsent,
} from '../../../server/areas/governance';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { storeDocument } from '../../../server/kernel/documents';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import locateRoute from '../../../server/api/huvela/ui/governance/requests/locate.get';
import {
  TEST_NOW, type TestContext, auditEventsOf, createTestContext, expectAuditEvent, grantFor,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('governance-consents-test:alpha');
const RECRUITING = 'huvela.recruiting.manage';
const POOL = 'recruiting.test_pool';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'governance', declaration }))));
  cleanups.push(registerDefaults('governance', defaults));
  cleanups.push(registerDefaults('documents', documentsDefaults));
  cleanups.push(registerConsentPurpose({ code: POOL, owner: 'recruiting', capability: RECRUITING }));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()!();
});

let entities = 0;

async function legalEntity(t: TestContext): Promise<Id> {
  entities += 1;
  const created = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, entities), legalName: `Alfa Consentimentos ${entities} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return created.id;
}

/** A file a member of staff scanned or saved, as generated HTML. */
const file = (name: string, body: string) => ({ name, bytes: new TextEncoder().encode(`<p>${body}</p>`), generated: 'text/html' as const });

/**
 * An Organization with two Legal Entities, a candidate at the plant with a scanned consent form
 * about them, the consent text the form carries, and a recruiter holding only the recruiting
 * capability over the plant.
 */
async function world(options: { clock?: ReturnType<typeof manualClock> } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.documents.view', 'huvela.documents.manage', RECRUITING] });
  const plant = await legalEntity(t);
  const office = await legalEntity(t);
  const candidate = t.people.addRelationship({ name: 'Juliana Candidata', legalEntityId: plant, start: day('2024-01-02') });
  const other = t.people.addRelationship({ name: 'Otávio Outro', legalEntityId: plant, start: day('2024-01-02') });
  const officeWorker = t.people.addRelationship({ name: 'Olga Escritório', legalEntityId: office, start: day('2024-01-02') });
  const text = await storeDocument(t.ctx, { type: 'policy', legalEntityId: plant, dataClass: 'directory', title: 'Termo do banco de talentos, versão 1', file: file('termo.html', 'Autorizo manter meus dados no banco de talentos por 12 meses.') });
  const evidenceOf = async (personId: Id, legalEntityId: Id) => (await storeDocument(t.ctx, {
    type: 'other', personId, legalEntityId, dataClass: 'personal_identity', title: 'Formulário de consentimento assinado', file: file('formulario.html', 'Assinado em papel.'),
  })).id;
  const evidence = await evidenceOf(candidate.personId, plant);
  const recruiter = await t.asUser({ id: 'recruiter' }, { permissions: [RECRUITING] });
  await grantFor(t, recruiter, { capabilities: [RECRUITING], legalEntityIds: [plant] });
  return { t, plant, office, candidate, other, officeWorker, textVersionId: text.current!.id, evidence, evidenceOf, recruiter };
}

type World = Awaited<ReturnType<typeof world>>;

/** The consent a recruiter records from the signed form. */
function staffConsent(w: World, extra: Partial<Parameters<typeof recordConsent>[1]> = {}): Parameters<typeof recordConsent>[1] {
  return {
    personId: w.candidate.personId,
    legalEntityId: w.plant,
    purpose: POOL,
    means: 'recorded_by_staff',
    evidenceDocumentId: w.evidence,
    textVersionId: w.textVersionId,
    ...extra,
  };
}

async function eventsOf(t: TestContext, type: string) {
  return t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
}

describe('consent recorded by staff for a purpose an area owns', () => {
  it('records it with the evidence Document and the text version, under the owning area\'s capability only', async () => {
    const w = await world();
    const given = await expectAuditEvent(w.recruiter, { action: 'governance.consent.recorded', subject: { kind: 'consent', personId: w.candidate.personId } }, () =>
      recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2027-11-14') })));
    expect(given).toMatchObject({
      purpose: POOL,
      owner: 'recruiting',
      purposeLabel: { key: 'huvela.recruiting.consent_purposes.test_pool' },
      means: 'recorded_by_staff',
      acceptanceId: null,
      evidenceDocumentId: w.evidence,
      evidenceVersionId: expect.any(String),
      textVersionId: w.textVersionId,
      givenBy: 'subject',
      guardianName: null,
      givenAt: TEST_NOW,
      expiresOn: '2027-11-14',
      state: 'given',
    });
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w))).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_already_given' });
    expect(await listConsents(w.t.ctx, {})).toEqual([expect.objectContaining({ id: given.id, owner: 'recruiting' })]);
  });

  it('is refused under another capability, outside the Grant, and for a Catalog purpose without the governance Permission', async () => {
    const w = await world();
    const officer = await w.t.asUser({ id: 'officer' }, { permissions: ['huvela.requests.manage', 'huvela.governance.view'] });
    await grantFor(w.t, officer, { capabilities: ['huvela.people.view'] });
    await expect(recordConsent(officer.ctx, staffConsent(w))).rejects.toSatisfy((error: unknown) => HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access'));
    const officeEvidence = await w.evidenceOf(w.officeWorker.personId, w.office);
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { personId: w.officeWorker.personId, legalEntityId: w.office, evidenceDocumentId: officeEvidence })))
      .rejects.toMatchObject({ code: 'no_access' });
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { purpose: 'talent_pool' }))).rejects.toMatchObject({ code: 'no_permission' });
    expect(await listConsents(w.t.ctx, { includeWithdrawn: true })).toEqual([]);
  });

  it('refuses a ticked box without evidence, evidence about someone else, a missing text, an unnamed guardian, a past expiry and the means that wait for the Host', async () => {
    const w = await world();
    const refused = (rule: string, code = 'invalid_input') => ({ code, i18nKey: `huvela.governance.errors.${rule}` });
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { evidenceDocumentId: null }))).rejects.toMatchObject(refused('evidence_required'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { textVersionId: null }))).rejects.toMatchObject(refused('text_version_required'));
    const elsewhere = await w.evidenceOf(w.other.personId, w.plant);
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { evidenceDocumentId: elsewhere }))).rejects.toMatchObject(refused('evidence_not_of_person'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { evidenceDocumentId: newId() }))).rejects.toMatchObject(refused('evidence_not_of_person'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { givenBy: 'guardian' }))).rejects.toMatchObject(refused('guardian_required'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2026-11-14') }))).rejects.toMatchObject(refused('expiry_not_in_future'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { givenAt: Instant.parse('2026-11-15T12:00:00.000Z') }))).rejects.toMatchObject(refused('given_in_future'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { means: 'guest_link' }))).rejects.toMatchObject(refused('means_not_available', 'domain_rule_violated'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { means: 'public_form' }))).rejects.toMatchObject(refused('means_not_available', 'domain_rule_violated'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { means: 'acceptance' }))).rejects.toMatchObject(refused('acceptance_required'));
    await expect(recordConsent(w.recruiter.ctx, staffConsent(w, { purpose: 'recruiting.unknown_pool' }))).rejects.toMatchObject({ code: 'no_permission' });
    expect(await auditEventsOf(w.t)).not.toContainEqual(expect.objectContaining({ action: 'governance.consent.recorded' }));
  });

  it('names the guardian who gave it for a minor', async () => {
    const w = await world();
    const given = await recordConsent(w.recruiter.ctx, staffConsent(w, { givenBy: 'guardian', guardian: { name: 'Marta Candidata', relation: 'mãe' }, givenAt: Instant.parse('2026-11-10T15:00:00.000Z') }));
    expect(given).toMatchObject({ givenBy: 'guardian', guardianName: 'Marta Candidata', guardianRelation: 'mãe', givenAt: '2026-11-10T15:00:00.000Z' });
  });
});

describe('the end of a consent', () => {
  it('publishes its withdrawal once for the owning area, and the expiry it had planned never runs', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const given = await recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2026-12-14') }));
    await expect(withdrawConsent(w.recruiter.ctx, { id: given.id }, { expectedVersion: given.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const withdrawn = await expectAuditEvent(w.recruiter, { action: 'governance.consent.withdrawn', subject: { kind: 'consent', id: given.id }, reason: 'Pediu por telefone' }, () =>
      withdrawConsent(w.recruiter.ctx, { id: given.id, reason: 'Pediu por telefone' }, { expectedVersion: given.version }));
    expect(withdrawn).toMatchObject({ state: 'withdrawn', withdrawalReason: 'Pediu por telefone', withdrawnByName: expect.any(String) });
    await expect(withdrawConsent(w.recruiter.ctx, { id: given.id })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_already_withdrawn' });

    clock.advance(Duration.hours(24 * 31));
    await runDue(w.t.ctx);
    const events = await eventsOf(w.t, 'governance.consent.withdrawn.v1');
    expect(events.map(event => event.data)).toEqual([{ consentId: given.id, purpose: POOL, owner: 'recruiting', personId: w.candidate.personId, legalEntityId: w.plant }]);
    expect(await eventsOf(w.t, 'governance.consent.expired.v1')).toEqual([]);
    expect(await listConsents(w.t.ctx, { includeWithdrawn: true })).toEqual([expect.objectContaining({ id: given.id, state: 'withdrawn' })]);
  });

  it('lets the privacy officer withdraw an area\'s consent when answering a revocation, and no one without either', async () => {
    const w = await world();
    const given = await recordConsent(w.recruiter.ctx, staffConsent(w));
    const stranger = await w.t.asUser({ id: 'stranger' }, { permissions: ['huvela.governance.view'] });
    await expect(withdrawConsent(stranger.ctx, { id: given.id })).rejects.toSatisfy((error: unknown) => HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access'));
    const officer = await w.t.asUser({ id: 'officer' }, { permissions: ['huvela.requests.manage'] });
    await expect(withdrawConsent(officer.ctx, { id: given.id, reason: 'Requisição do titular' })).resolves.toMatchObject({ state: 'withdrawn' });
    expect(await eventsOf(w.t, 'governance.consent.withdrawn.v1')).toHaveLength(1);
  });

  it('expires on its expiry day through due work, publishing the expiry once, and takes a renewal', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const given = await recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2026-12-14') }));
    clock.advance(Duration.hours(24 * 29));
    await runDue(w.t.ctx);
    expect(await eventsOf(w.t, 'governance.consent.expired.v1')).toEqual([]);

    clock.advance(Duration.hours(24));
    await runDue(w.t.ctx);
    await runDue(w.t.ctx);
    const events = await eventsOf(w.t, 'governance.consent.expired.v1');
    expect(events.map(event => event.data)).toEqual([{ consentId: given.id, purpose: POOL, owner: 'recruiting', personId: w.candidate.personId, legalEntityId: w.plant }]);
    expect((await auditEventsOf(w.t)).filter(event => event.action === 'governance.consent.expired' && event.subject.id === given.id)).toHaveLength(1);
    expect(await listConsents(w.t.ctx, {})).toEqual([]);
    expect(await listConsents(w.t.ctx, { includeWithdrawn: true })).toEqual([expect.objectContaining({ id: given.id, state: 'expired' })]);
    await expect(withdrawConsent(w.recruiter.ctx, { id: given.id })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_expired' });

    const renewed = await recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2027-12-14') }));
    expect(renewed).toMatchObject({ state: 'given' });
    expect(await eventsOf(w.t, 'governance.consent.expired.v1')).toHaveLength(1);
  });

  it('reads as expired from its expiry day even before the work runs, and a renewal then records the expiry once', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const given = await recordConsent(w.recruiter.ctx, staffConsent(w, { expiresOn: day('2026-11-20') }));
    clock.advance(Duration.hours(24 * 7));
    expect(await listConsents(w.t.ctx, { includeWithdrawn: true })).toEqual([expect.objectContaining({ id: given.id, state: 'expired' })]);
    await recordConsent(w.recruiter.ctx, staffConsent(w));
    await runDue(w.t.ctx);
    expect(await eventsOf(w.t, 'governance.consent.expired.v1')).toHaveLength(1);
    expect((await listConsents(w.t.ctx, {})).map(item => item.state)).toEqual(['given']);
  });
});

describe('registering consent purposes', () => {
  it('refuses a shared capability, a code outside the owner\'s folder and a second registration', () => {
    expect(() => registerConsentPurpose({ code: 'recruiting.other_pool', owner: 'recruiting', capability: 'huvela.self.use' })).toThrow(/capability its module owns/);
    expect(() => registerConsentPurpose({ code: 'learning.alumni', owner: 'recruiting', capability: RECRUITING })).toThrow(/not under its owner/);
    expect(() => registerConsentPurpose({ code: POOL, owner: 'recruiting', capability: RECRUITING })).toThrow(/registered twice/);
  });
});

describe('subject locators', () => {
  it('find a record that has no Person yet from a contact alone, through the request intake', async () => {
    const w = await world();
    const intake = newId();
    const seen: unknown[] = [];
    undo.push(registerSubjectLocator({
      id: 'recruiting.test_intakes',
      async locate(_ctx, contact) {
        seen.push(contact);
        return contact.email === 'juliana@pessoal.example' ? [{ kind: 'recruiting_intake', id: intake, personId: null, legalEntityId: w.plant, reference: 'INT-2026/0001' }] : [];
      },
    }));
    undo.push(registerSubjectLocator({
      id: 'recruiting.test_people',
      async locate(_ctx, contact) {
        return contact.phone === '5500980000101' ? [{ kind: 'person', id: w.candidate.personId, personId: w.candidate.personId, legalEntityId: null, reference: null }] : [];
      },
    }));
    const found = await locateSubject(w.t.ctx, { email: ' Juliana@Pessoal.Example ', phone: '+55 (00) 98000-0101' });
    expect(seen).toEqual([{ email: 'juliana@pessoal.example', phone: '5500980000101' }]);
    expect(found).toEqual({
      matches: [
        { locator: 'recruiting.test_people', kind: 'person', id: w.candidate.personId, personId: w.candidate.personId, legalEntityId: null, reference: null },
        { locator: 'recruiting.test_intakes', kind: 'recruiting_intake', id: intake, personId: null, legalEntityId: w.plant, reference: 'INT-2026/0001' },
      ],
      personIds: [w.candidate.personId],
      failed: [],
    });

    const response = await w.t.request(locateRoute, { query: { email: 'juliana@pessoal.example' } });
    expect(response).toMatchObject({ status: 200, body: { matches: [{ kind: 'recruiting_intake', id: intake }], personIds: [] } });
  });

  it('report a locator that could not answer, refuse an empty contact, and need the requests Permission', async () => {
    const w = await world();
    undo.push(registerSubjectLocator({
      id: 'recruiting.test_broken',
      async locate() {
        throw new HuvelaError('unsupported', { message: 'not yet' });
      },
    }));
    expect(await locateSubject(w.t.ctx, { email: 'ninguem@example.test' })).toEqual({ matches: [], personIds: [], failed: ['recruiting.test_broken'] });
    await expect(locateSubject(w.t.ctx, { email: ' ', phone: '12' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.contact_required' });
    await expect(locateSubject(w.recruiter.ctx, { email: 'ninguem@example.test' })).rejects.toMatchObject({ code: 'no_permission' });
    expect(() => registerSubjectLocator({ id: 'recruiting.test_broken', locate: async () => [] })).toThrow(/registered twice/);
    expect(() => registerSubjectLocator({ id: 'Broken', locate: async () => [] })).toThrow(/<module>\.<name>/);
  });
});
