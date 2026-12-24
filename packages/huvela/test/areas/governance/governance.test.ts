/**
 * The governance area through its entry point (ADR 0011): data-subject requests with their
 * protocol, deadline, export and answer; Legal Holds and an approved disposal batch; consent to an
 * optional purpose, proved by an Acceptance, and its withdrawal; incident records; the audit and
 * access-log viewers, the Evidence Chain and failed deliveries. Typed errors, audit events, a
 * version conflict, the routes' access cases and the demo seed.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaults } from '../../../server/areas/governance/defaults';
import { demo } from '../../../server/areas/governance/demo';
import { privacy } from '../../../server/areas/governance/privacy';
import {
  accessLogFilters, approveDisposal, assessIncident, auditTrailFilters, searchConsents, searchDisposal, searchHolds, searchIncidents, searchRegistry, searchRequests, closeIncident, closeRequest, consentProofs, deliveryFailures, disposalBatches, exportRequest, getIncident,
  getRequest, governanceOverview, legalHolds, liftHold, listAccessLog, listAuditTrail, listConsents, listEthicsReferrals, listIncidents, listRequests,
  noteIncidentCommunication, openRequest, placeHold, proposeDisposal, recordConsent, recordIncident, verifyChain, withdrawConsent,
} from '../../../server/areas/governance';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { accessLog } from '../../../server/kernel/audit/schema';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { demo as documentsDemo } from '../../../server/kernel/documents/demo';
import {
  acceptDocument, acceptanceToShow, createPolicy, pendingAcceptances,
} from '../../../server/kernel/documents';
import type { Id } from '../../../server/kernel/ids';
import { endPurpose, executeDisposal, exportFor, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { demo as privacyDemo } from '../../../server/kernel/privacy/demo';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import accessLogRoute from '../../../server/api/huvela/ui/governance/access-log.get';
import auditRoute from '../../../server/api/huvela/ui/governance/audit.get';
import requestRoute from '../../../server/api/huvela/ui/governance/requests/[id].get';
import openRequestRoute from '../../../server/api/huvela/ui/governance/requests/index.post';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('governance-test:alpha');
const REQUESTS_ACTIVITY = 'governance.data_subject_requests';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'governance', declaration }))));
  cleanups.push(registerDefaults('governance', defaults));
  cleanups.push(registerDefaults('documents', documentsDefaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

let entities = 0;

/** An Organization with a Brazilian Legal Entity (the `br` deadlines apply), a Portuguese one (none do), Ana and Bruno in Brazil, and the test user holding a Grant over everyone. */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.documents.view', 'huvela.documents.manage'] });
  entities += 1;
  const brazil = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, entities), legalName: `Alfa Governança ${entities} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const [portugal] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: brazil.id, start: day('2024-01-02') });
  const bruno = t.people.addRelationship({ name: 'Bruno Teste', legalEntityId: brazil.id, start: day('2024-01-02') });
  return { brazil: brazil.id, portugal: portugal!, ana, bruno };
}

async function world() {
  const t = await createTestContext({ permissions: 'all' });
  return { t, ...(await arrange(t)) };
}

/** An Acceptance the Person gives of a policy published to them, through their own linked user. */
async function acceptanceBy(t: TestContext, person: { personId: Id; relationshipId: Id }, legalEntityId: Id, userId: string): Promise<Id> {
  const user = await t.asUser({ id: userId }, { permissions: ['huvela.self.use'] });
  await linkFor(t, user, person.personId);
  await createPolicy(t.ctx, { legalEntityId, title: 'Uso de imagem', text: 'Autorizo o uso da minha imagem na comunicação interna.', members: { list: [{ relationshipId: person.relationshipId }] } });
  const [request] = await pendingAcceptances(user.ctx, {});
  const shown = await acceptanceToShow(user.ctx, { requestId: request!.id });
  const accepted = await acceptDocument(user.ctx, { requestId: request!.id, contentHash: shown.contentHash, locale: shown.locale, confirmed: true }, { expectedVersion: request!.version });
  return accepted.acceptance!.id;
}

describe('data-subject requests', () => {
  it('open with a protocol and the earliest legal deadline of the Legal Entities they span', async () => {
    const { t, brazil, portugal, ana, bruno } = await world();
    const request = await expectAuditEvent(t, { action: 'governance.data_subject_request.opened', subject: { kind: 'data_subject_request' } }, () => openRequest(t.ctx, {
      personId: ana.personId, legalEntityId: portugal, otherLegalEntityIds: [brazil], right: 'access', channel: 'email', receivedOn: day('2026-11-10'), details: 'Quero uma cópia dos meus dados.',
    }));
    expect(request).toMatchObject({
      protocol: '2026/00001', state: 'open', standing: 'on_time', dueOn: '2026-11-25', daysLeft: 11, personName: 'Ana Teste',
      legalEntityIds: [portugal, brazil], deadline: { legalEntityId: brazil, source: 'LGPD, art. 19, II', awaitingValidation: true },
    });
    expect(request.deadline!.versions.map(pin => pin.key)).toContain('governance.deadlines');

    const erasure = await openRequest(t.ctx, { personId: bruno.personId, legalEntityId: brazil, right: 'erasure', channel: 'in_person' });
    expect(erasure).toMatchObject({ protocol: '2026/00002', receivedOn: '2026-11-14', dueOn: null, standing: 'no_deadline' });

    const late = await openRequest(t.ctx, { personId: bruno.personId, legalEntityId: brazil, right: 'confirmation', channel: 'letter', receivedOn: day('2026-10-20') });
    expect(late).toMatchObject({ dueOn: '2026-11-04', standing: 'overdue', daysLeft: -10 });
    expect((await listRequests(t.ctx, {})).map(item => item.protocol)).toEqual(['2026/00003', '2026/00001', '2026/00002']);
  });

  it('refuses a request received in the future, about an unknown Person, or without the Permission', async () => {
    const { t, brazil, ana } = await world();
    await expect(openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email', receivedOn: day('2026-11-20') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.received_in_future' });
    await expect(openRequest(t.ctx, { personId: brazil, legalEntityId: brazil, right: 'access', channel: 'email' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.unknown_person' });
    t.session.revoke('huvela.requests.manage');
    await expect(openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email' }))
      .rejects.toMatchObject({ code: 'no_permission' });
  });

  it('export what Huvela holds about the person, logged with the protocol, then close with the answer', async () => {
    const { t, brazil, ana } = await world();
    const request = await openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email', details: 'Cópia dos dados.' });
    await expect(closeRequest(t.ctx, { id: request.id, outcome: 'fulfilled', answer: 'Enviado.' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.export_required' });

    const exported = await expectAuditEvent(t, { action: 'governance.data_subject_request.exported', subject: { kind: 'data_subject_request', id: request.id } }, () =>
      exportRequest(t.ctx, { id: request.id }, { expectedVersion: request.version }));
    expect(exported.request).toMatchObject({ state: 'in_progress', exportId: exported.export.id });
    expect(exported.export.activities.find(item => item.activity === REQUESTS_ACTIVITY)?.data).toEqual([expect.objectContaining({ protocol: request.protocol, details: 'Cópia dos dados.' })]);
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.rule, 'privacy.data_subject_export')));
    expect(logged.map(row => row.reason)).toContain(`${request.protocol} (access)`);

    await expect(closeRequest(t.ctx, { id: request.id, outcome: 'fulfilled', answer: '  ' }, { expectedVersion: 2 }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.answer_required' });
    await expect(closeRequest(t.ctx, { id: request.id, outcome: 'fulfilled', answer: 'Enviado.' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict', details: { expected: 1, current: 2 } });
    const closed = await expectAuditEvent(t, {
      action: 'governance.data_subject_request.closed',
      subject: { kind: 'data_subject_request', id: request.id },
      changed: [{ field: 'data_subject_request.state', from: 'in_progress', to: 'closed' }],
    }, () => closeRequest(t.ctx, { id: request.id, outcome: 'fulfilled', answer: 'Cópia enviada por e-mail seguro.' }, { expectedVersion: 2 }));
    expect(closed).toMatchObject({ state: 'closed', standing: 'closed', outcome: 'fulfilled', daysLeft: null });
    await expect(exportRequest(t.ctx, { id: request.id }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.request_closed' });
    expect(await listRequests(t.ctx, {})).toEqual([]);
    expect((await listRequests(t.ctx, { state: 'closed' })).map(item => item.id)).toEqual([request.id]);
  });

  it('show a viewer only the requests of the Persons they may see', async () => {
    const { t, brazil, portugal, ana } = await world();
    const request = await openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email' });
    const outside = await t.asUser({ id: 'outside' }, { permissions: 'all' });
    await grantFor(t, outside, { capabilities: ['huvela.people.view'], legalEntityIds: [portugal] });
    expect(await listRequests(outside.ctx, {})).toEqual([]);
    await expect(getRequest(outside.ctx, { id: request.id })).rejects.toMatchObject({ code: 'not_found' });
    const lacking = await t.asUser({ id: 'lacking' }, { permissions: 'all' });
    await grantFor(t, lacking, { capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    const [seen] = await listRequests(lacking.ctx, {});
    expect(seen).toMatchObject({ id: request.id, details: null });
    expect(seen!.accessHidden).toContain('details');
  });
});

describe('Legal Holds and disposal', () => {
  it('place and lift a hold, named for the screens', async () => {
    const { t, brazil, ana } = await world();
    const hold = await expectAuditEvent(t, { action: 'privacy.legal_hold.placed' }, () =>
      placeHold(t.ctx, { scope: { personId: ana.personId, legalEntityId: brazil }, reason: 'Ação trabalhista' }));
    const [listed] = await legalHolds(t.ctx, {});
    expect(listed).toMatchObject({ id: hold.id, personName: 'Ana Teste', legalEntityName: expect.stringContaining('Alfa Governança'), inForce: true });
    await expect(liftHold(t.ctx, { id: hold.id, reason: 'Acordo' }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await liftHold(t.ctx, { id: hold.id, reason: 'Acordo homologado' }, { expectedVersion: hold.version });
    expect(await legalHolds(t.ctx, {})).toEqual([]);
    expect(await legalHolds(t.ctx, { includeLifted: true })).toEqual([expect.objectContaining({ inForce: false, liftReason: 'Acordo homologado' })]);
  });

  it('approve a disposal batch of requests whose retention ended, which erases them', async () => {
    const { t, brazil, bruno } = await world();
    const request = await openRequest(t.ctx, { personId: bruno.personId, legalEntityId: brazil, right: 'erasure', channel: 'email', receivedOn: day('2026-11-01') });
    await closeRequest(t.ctx, { id: request.id, outcome: 'refused', answer: 'Os dados são mantidos por obrigação legal.' });
    await endPurpose(t.ctx, { activity: REQUESTS_ACTIVITY, legalEntityId: brazil, personId: bruno.personId, anchor: day('2020-01-10') });
    expect(await listRequests(t.ctx, { state: 'all' })).toEqual([]);

    const proposed = await proposeDisposal(t.ctx, {});
    const [batch] = await disposalBatches(t.ctx, {});
    expect(batch).toMatchObject({ id: proposed!.id, state: 'proposed', items: [{ activity: REQUESTS_ACTIVITY, personName: 'Bruno Teste', dueOn: '2025-01-10' }] });
    expect(await searchDisposal(t.ctx, { state: ['proposed'], q: 'bruno' })).toMatchObject({ total: 1, items: [{ id: proposed!.id }] });
    expect((await searchDisposal(t.ctx, { state: ['executed'] })).total).toBe(0);
    expect((await searchDisposal(t.ctx, { q: 'nobody' })).total).toBe(0);
    await expect(approveDisposal(t.ctx, { batchId: batch!.id }, { expectedVersion: 9 })).rejects.toMatchObject({ code: 'version_conflict' });
    t.session.revoke('huvela.disposal.approve');
    await expect(approveDisposal(t.ctx, { batchId: batch!.id })).rejects.toMatchObject({ code: 'no_permission' });
    t.session.grant('huvela.disposal.approve');
    const approved = await approveDisposal(t.ctx, { batchId: batch!.id, reason: 'Prazo de guarda vencido' }, { expectedVersion: batch!.version });
    expect(approved.state).toBe('approved');
    const executed = await executeDisposal(t.ctx, { batchId: batch!.id });
    expect(executed.items.map(item => item.outcome)).toEqual(['disposed']);
    await expect(getRequest(t.ctx, { id: request.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('consent records', () => {
  it('record a consent to an optional purpose proved by the Person\'s Acceptance, and withdraw it', async () => {
    const { t, brazil, ana, bruno } = await world();
    const acceptanceId = await acceptanceBy(t, ana, brazil, 'ana');
    expect((await consentProofs(t.ctx, { personId: ana.personId })).items.map(item => item.id)).toEqual([acceptanceId]);

    const given = await expectAuditEvent(t, { action: 'governance.consent.recorded', subject: { kind: 'consent' } }, () =>
      recordConsent(t.ctx, { personId: ana.personId, legalEntityId: brazil, purpose: 'internal_communication_image', acceptanceId }));
    expect(given).toMatchObject({
      state: 'given', personName: 'Ana Teste', purposeLabel: { key: 'huvela.governance.consents.purposes.internal_communication_image' }, acceptanceId,
      means: 'acceptance', owner: 'governance', givenBy: 'subject', evidenceDocumentId: null, textVersionId: expect.any(String), expiresOn: null,
    });
    await expect(recordConsent(t.ctx, { personId: ana.personId, legalEntityId: brazil, purpose: 'internal_communication_image', acceptanceId }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_already_given' });
    await expect(recordConsent(t.ctx, { personId: bruno.personId, legalEntityId: brazil, purpose: 'internal_community', acceptanceId }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.acceptance_not_of_person' });
    await expect(recordConsent(t.ctx, { personId: ana.personId, legalEntityId: brazil, purpose: 'free_lunch', acceptanceId }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.unknown_purpose' });
    await expect(recordConsent(t.ctx, { personId: ana.personId, legalEntityId: brazil, purpose: REQUESTS_ACTIVITY, acceptanceId }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_not_the_basis' });

    await expect(withdrawConsent(t.ctx, { id: given.id }, { expectedVersion: 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    const withdrawn = await expectAuditEvent(t, { action: 'governance.consent.withdrawn', subject: { kind: 'consent', id: given.id }, reason: 'Pediu por e-mail' }, () =>
      withdrawConsent(t.ctx, { id: given.id, reason: 'Pediu por e-mail' }, { expectedVersion: given.version }));
    expect(withdrawn).toMatchObject({ state: 'withdrawn', withdrawalReason: 'Pediu por e-mail' });
    await expect(withdrawConsent(t.ctx, { id: given.id })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.consent_already_withdrawn' });
    expect(await listConsents(t.ctx, {})).toEqual([]);
    expect(await listConsents(t.ctx, { includeWithdrawn: true })).toEqual([expect.objectContaining({ id: given.id, state: 'withdrawn' })]);

    const searched = await searchConsents(t.ctx, { q: 'ana', state: ['withdrawn'] });
    expect(searched).toMatchObject({ total: 1, items: [{ id: given.id }], purposes: [{ code: 'internal_communication_image' }] });
    expect((await searchConsents(t.ctx, { state: ['given'] })).total).toBe(0);
    expect((await searchConsents(t.ctx, { purpose: ['internal_community'] })).total).toBe(0);
    expect((await searchConsents(t.ctx, { to: day('2020-01-01') })).total).toBe(0);
    const other = await createTestContext({ permissions: 'all' });
    expect((await searchConsents(other.ctx, {})).total).toBe(0);
  });
});

describe('incident records', () => {
  it('record an incident with its communication deadlines, assess it, note the communications and close it', async () => {
    const { t, brazil } = await world();
    const incident = await expectAuditEvent(t, { action: 'governance.incident_record.recorded', subject: { kind: 'incident_record' } }, () => recordIncident(t.ctx, {
      legalEntityIds: [brazil], title: 'Holerites enviados ao destinatário errado', detectedAt: Instant.parse('2026-11-12T13:00:00Z'), awareOn: day('2026-11-12'),
      dataClasses: ['payroll_financial'], subjectsAffected: 18,
    }));
    // Three business days (banking: Monday to Friday) after Thursday 12 November 2026.
    expect(incident).toMatchObject({ protocol: 'INC-2026/0001', state: 'open', relevantRisk: null });
    expect(incident.duties).toEqual([
      expect.objectContaining({ duty: 'authority', dueOn: '2026-11-17', standing: 'awaiting_assessment', deadline: expect.objectContaining({ source: 'Resolução CD/ANPD 15/2024, art. 6º' }) }),
      expect.objectContaining({ duty: 'subjects', dueOn: '2026-11-17', standing: 'awaiting_assessment' }),
    ]);
    await expect(closeIncident(t.ctx, { id: incident.id })).rejects.toMatchObject({ i18nKey: 'huvela.governance.errors.assessment_required' });
    await expect(noteIncidentCommunication(t.ctx, { id: incident.id, to: 'authority', on: day('2026-11-13') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.governance.errors.assessment_required' });

    const assessed = await assessIncident(t.ctx, { id: incident.id, relevantRisk: true, assessment: 'Dados financeiros expostos a terceiro.' }, { expectedVersion: 1 });
    expect(assessed.duties.map(duty => duty.standing)).toEqual(['due', 'due']);
    await expect(closeIncident(t.ctx, { id: incident.id })).rejects.toMatchObject({ i18nKey: 'huvela.governance.errors.communications_pending' });
    await expect(noteIncidentCommunication(t.ctx, { id: incident.id, to: 'authority', on: day('2026-11-20') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.communication_in_future' });
    await expectAuditEvent(t, { action: 'governance.incident_record.communicated', changed: [{ field: 'incident_record.authority_notified_on', to: '2026-11-13' }] }, () =>
      noteIncidentCommunication(t.ctx, { id: incident.id, to: 'authority', on: day('2026-11-13') }));
    await expect(noteIncidentCommunication(t.ctx, { id: incident.id, to: 'authority', on: day('2026-11-13') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.governance.errors.communication_already_noted' });
    await noteIncidentCommunication(t.ctx, { id: incident.id, to: 'subjects', on: day('2026-11-14') });
    const closed = await closeIncident(t.ctx, { id: incident.id }, { expectedVersion: 4 });
    expect(closed).toMatchObject({ state: 'closed', duties: [{ standing: 'done' }, { standing: 'done' }] });
    expect(await listIncidents(t.ctx, {})).toEqual([]);
    expect((await getIncident(t.ctx, { id: incident.id })).state).toBe('closed');
  });

  it('owe no communication once assessed without relevant risk, and show none for a Legal Entity whose pack lists no deadline', async () => {
    const { t, portugal } = await world();
    const incident = await recordIncident(t.ctx, { legalEntityIds: [portugal], title: 'Portátil perdido, cifrado', detectedAt: Instant.parse('2026-11-13T09:00:00Z'), dataClasses: ['directory'] });
    expect(incident.duties.map(duty => duty.dueOn)).toEqual([null, null]);
    const assessed = await assessIncident(t.ctx, { id: incident.id, relevantRisk: false, assessment: 'Disco cifrado; sem risco relevante.' });
    expect(assessed.duties).toEqual([]);
    await expect(noteIncidentCommunication(t.ctx, { id: incident.id, to: 'subjects', on: day('2026-11-14') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.governance.errors.no_communication_owed' });
    expect((await closeIncident(t.ctx, { id: incident.id })).state).toBe('closed');
    t.session.revoke('huvela.incidents.manage');
    await expect(recordIncident(t.ctx, { legalEntityIds: [portugal], title: 'x', detectedAt: Instant.parse('2026-11-13T09:00:00Z'), dataClasses: [] }))
      .rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the viewers', () => {
  it('show the audit trail, searched, filtered and paged, and only what the viewer may see about Persons', async () => {
    const { t, brazil, portugal, ana } = await world();
    const request = await openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email' });
    await recordIncident(t.ctx, { legalEntityIds: [portugal], title: 'Portátil perdido', detectedAt: Instant.parse('2026-11-13T09:00:00Z'), dataClasses: ['directory'] });
    const ours = ['governance.incident_record.recorded', 'governance.data_subject_request.opened'];

    const page = await listAuditTrail(t.ctx, { action: ours });
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(page.items.map(item => item.action)).toEqual(ours);
    expect(page.items[1]).toMatchObject({ subjectId: request.id, personId: ana.personId, personName: 'Ana Teste', actorId: t.session.user.id });
    const second = await listAuditTrail(t.ctx, { action: ours, page: 2, pageSize: 1 });
    expect(second).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(second.items.map(item => item.action)).toEqual(['governance.data_subject_request.opened']);
    expect((await listAuditTrail(t.ctx, { q: 'INCIDENT recorded' })).items.map(item => item.action)).toEqual(['governance.incident_record.recorded']);
    expect((await listAuditTrail(t.ctx, { personId: ana.personId })).items.every(item => item.personId === ana.personId)).toBe(true);
    expect((await listAuditTrail(t.ctx, { action: ours, actor: ['somebody-else'] })).total).toBe(0);
    expect((await listAuditTrail(t.ctx, { action: ours, actor: [t.session.user.id] })).total).toBe(2);
    const today = t.ctx.clock.now().slice(0, 10) as LocalDate;
    expect((await listAuditTrail(t.ctx, { action: ours, from: today, to: today })).total).toBe(2);
    expect((await listAuditTrail(t.ctx, { action: ours, to: day('2020-01-01') })).total).toBe(0);

    const filters = await auditTrailFilters(t.ctx, {});
    expect(filters.actions).toEqual(expect.arrayContaining(ours));
    expect(filters.actors.map(actor => actor.id)).toContain(t.session.user.id);

    const outside = await t.asUser({ id: 'outside-auditor' }, { permissions: 'all' });
    await grantFor(t, outside, { capabilities: ['huvela.people.view'], legalEntityIds: [portugal] });
    expect((await listAuditTrail(outside.ctx, { action: ours })).items.map(item => item.action)).toEqual(['governance.incident_record.recorded']);

    const other = await createTestContext({ permissions: 'all' });
    expect((await listAuditTrail(other.ctx, { action: ours })).total).toBe(0);
    expect((await auditTrailFilters(other.ctx, {})).actions).not.toContain('governance.data_subject_request.opened');

    const stranger = await t.asUser({ id: 'no-audit' }, { permissions: ['huvela.governance.view', 'huvela.people.view'] });
    await expect(listAuditTrail(stranger.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(auditTrailFilters(stranger.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(listAccessLog(stranger.ctx, { reason: 'Curiosity' })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('show the access log only with a reason, and log the reading itself', async () => {
    const { t, ana } = await world();
    await exportFor(t.ctx, { personId: ana.personId, reason: 'Requisição 2026/00009' });
    await expect(listAccessLog(t.ctx, { reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.reason_required' });
    const first = await listAccessLog(t.ctx, { reason: 'Revisão trimestral' });
    expect(first.items).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'privacy.data_subject_export', access: 'export', reason: 'Requisição 2026/00009', personNames: ['Ana Teste'] })]));
    const second = await listAccessLog(t.ctx, { reason: 'Revisão trimestral' });
    expect(second.items[0]).toMatchObject({ rule: 'audit.access_log_read', reason: 'Revisão trimestral', entryPoint: 'governance.accessLog', personIds: [ana.personId] });
    expect(second.total).toBeGreaterThanOrEqual(2);
    const exports = await listAccessLog(t.ctx, { reason: 'Revisão trimestral', access: ['export'], q: 'requisição' });
    expect(exports.items.length).toBeGreaterThan(0);
    expect(exports.items.every(item => item.rule === 'privacy.data_subject_export')).toBe(true);
    expect((await listAccessLog(t.ctx, { reason: 'Revisão trimestral', dataClass: ['health'] })).items.every(item => item.dataClass === 'health')).toBe(true);
    expect((await accessLogFilters(t.ctx, {})).actors.map(actor => actor.id)).toContain(t.session.user.id);
    const other = await createTestContext({ permissions: 'all' });
    expect((await listAccessLog(other.ctx, { reason: 'Revisão trimestral', access: ['export'] })).total).toBe(0);
  });

  it('verify the Evidence Chain and list failed deliveries; summarise what needs attention', async () => {
    const { t, brazil, ana } = await world();
    await openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'confirmation', channel: 'email', receivedOn: day('2026-10-01') });
    expect(await verifyChain(t.ctx, {})).toMatchObject({ valid: true, verifiedAt: t.ctx.clock.now() });
    expect(await deliveryFailures(t.ctx, {})).toEqual({ items: [] });
    expect(await governanceOverview(t.ctx, {})).toEqual({
      requests: { open: 1, overdue: 1 }, incidents: { open: 0, overdue: 0 }, holdsInForce: 0, batchesAwaitingApproval: 0, failedDeliveries: 0,
    });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('governance.data_subject_request.opened');
  });
});

describe('the lists of the list grammar', () => {
  it('search, filter and page the data-subject requests, kept to the Organization', async () => {
    const { t, brazil, ana, bruno } = await world();
    const first = await openRequest(t.ctx, { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email', receivedOn: day('2026-10-01') });
    const second = await openRequest(t.ctx, { personId: bruno.personId, legalEntityId: brazil, right: 'erasure', channel: 'email', receivedOn: day('2026-11-10') });
    await closeRequest(t.ctx, { id: second.id, outcome: 'refused', answer: 'Mantidos por obrigação legal.' });
    const ids = (page: { items: readonly { id: Id }[] }) => page.items.map(item => item.id);

    expect(await searchRequests(t.ctx, {})).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect(ids(await searchRequests(t.ctx, { state: ['closed'] }))).toEqual([second.id]);
    expect(ids(await searchRequests(t.ctx, { state: ['open', 'in_progress'], right: ['access'] }))).toEqual([first.id]);
    expect(ids(await searchRequests(t.ctx, { standing: ['closed'] }))).toEqual([second.id]);
    expect(ids(await searchRequests(t.ctx, { q: 'BRUNO' }))).toEqual([second.id]);
    expect(ids(await searchRequests(t.ctx, { q: first.protocol }))).toEqual([first.id]);
    expect(ids(await searchRequests(t.ctx, { from: day('2026-11-01'), to: day('2026-11-30') }))).toEqual([second.id]);
    expect(await searchRequests(t.ctx, { page: 2, pageSize: 1 })).toMatchObject({ total: 2, page: 2, pageSize: 1, items: [expect.anything()] });

    const other = await createTestContext({ permissions: 'all' });
    expect((await searchRequests(other.ctx, {})).total).toBe(0);
  });

  it('search and filter incidents and Legal Holds, kept to the Organization', async () => {
    const { t, brazil, portugal, ana } = await world();
    const laptop = await recordIncident(t.ctx, { legalEntityIds: [portugal], title: 'Portátil perdido', detectedAt: Instant.parse('2026-11-13T09:00:00Z'), dataClasses: ['directory'] });
    const mail = await recordIncident(t.ctx, { legalEntityIds: [brazil], title: 'E-mail enviado ao destinatário errado', detectedAt: Instant.parse('2026-11-12T09:00:00Z'), dataClasses: ['compensation'] });
    await assessIncident(t.ctx, { id: laptop.id, relevantRisk: false, assessment: 'Disco cifrado.' });
    await closeIncident(t.ctx, { id: laptop.id });
    expect((await searchIncidents(t.ctx, {})).total).toBe(2);
    expect((await searchIncidents(t.ctx, { state: ['open', 'assessed'] })).items.map(item => item.id)).toEqual([mail.id]);
    expect((await searchIncidents(t.ctx, { q: 'portatil' })).items.map(item => item.id)).toEqual([laptop.id]);
    expect((await searchIncidents(t.ctx, { dataClass: ['compensation'] })).items.map(item => item.id)).toEqual([mail.id]);

    const personal = await placeHold(t.ctx, { scope: { personId: ana.personId, legalEntityId: brazil }, reason: 'Ação trabalhista' });
    const everything = await placeHold(t.ctx, { scope: { legalEntityId: portugal }, reason: 'Fiscalização' });
    await liftHold(t.ctx, { id: everything.id, reason: 'Encerrada' }, { expectedVersion: everything.version });
    expect((await searchHolds(t.ctx, {})).items.map(item => item.id)).toEqual([personal.id, everything.id]);
    expect((await searchHolds(t.ctx, { state: ['in_force'] })).items.map(item => item.id)).toEqual([personal.id]);
    expect((await searchHolds(t.ctx, { legalEntityId: [portugal] })).items.map(item => item.id)).toEqual([everything.id]);
    expect((await searchHolds(t.ctx, { q: 'ana trabalhista' })).items.map(item => item.id)).toEqual([personal.id]);

    const other = await createTestContext({ permissions: 'all' });
    expect((await searchIncidents(other.ctx, {})).total).toBe(0);
    expect((await searchHolds(other.ctx, {})).total).toBe(0);
  });

  it('search the record of processing operations by code, module, basis, and the purposes the client matched', async () => {
    const { t } = await world();
    const all = await searchRegistry(t.ctx, { pageSize: 100 });
    expect(all.total).toBeGreaterThan(0);
    expect(all.modules).toContain('governance');
    expect((await searchRegistry(t.ctx, { q: REQUESTS_ACTIVITY })).items.map(item => item.activity)).toEqual([REQUESTS_ACTIVITY]);
    expect((await searchRegistry(t.ctx, { q: 'pedidos de titulares', purposeMatches: [REQUESTS_ACTIVITY] })).items.map(item => item.activity)).toEqual([REQUESTS_ACTIVITY]);
    expect((await searchRegistry(t.ctx, { module: ['governance'] })).items.every(item => item.module === 'governance')).toBe(true);
    expect((await searchRegistry(t.ctx, { dataClass: ['health_clinical'] })).items.every(item => item.dataClasses.includes('health_clinical'))).toBe(true);
  });
});

describe('routes', () => {
  it('open a request through the route and refuse an invalid right', async () => {
    const { t, brazil, ana } = await world();
    const created = await t.request(openRequestRoute, { method: 'POST', body: { personId: ana.personId, legalEntityId: brazil, right: 'access', channel: 'email' } });
    expect(created).toMatchObject({ status: 201, body: { protocol: '2026/00001' } });
    const refused = await t.request(openRequestRoute, { method: 'POST', body: { personId: ana.personId, legalEntityId: brazil, right: 'everything', channel: 'email' } });
    expect(refused).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/governance/requests/[id]',
  route: requestRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Rota Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    const request = await openRequest(t.ctx, { personId: person.personId, legalEntityId: legalEntityId!, right: 'access', channel: 'email' });
    return { params: { id: request.id } };
  },
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      const request = await openRequest(t.ctx, { personId: subject.personId, legalEntityId: subject.legalEntityId, right: 'access', channel: 'email' });
      return { request: { params: { id: request.id } }, markers: [subject.personId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/governance/audit',
  route: auditRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [] } }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      await openRequest(t.ctx, { personId: subject.personId, legalEntityId: subject.legalEntityId, right: 'access', channel: 'email' });
      return { request: { query: { action: 'governance.data_subject_request.opened' } }, markers: [subject.personId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/governance/access-log',
  route: accessLogRoute,
  arrange: async () => ({ query: { reason: 'Revisão' } }),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [] } }),
  requiresReason: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      await exportFor(t.ctx, { personId: subject.personId, reason: 'Requisição de teste' });
      return { request: { query: {} }, markers: [subject.personId] };
    },
    withReason: (request, reason) => ({ ...request, query: { ...request.query, reason } }),
  },
});

describe('the demo story', () => {
  it('gives Grupo Taruvel requests (one overdue, one due soon), incidents (one past its deadlines), a consent, Ethics Referrals and a disposal batch awaiting approval', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'documents', demo: documentsDemo },
        { module: 'privacy', demo: privacyDemo },
        { module: 'governance', demo },
      ],
    });
    await grantFor(t, t, { capabilities: ['huvela.people.view'] });
    const open = await listRequests(t.ctx, {});
    expect(open.map(item => [item.right, item.standing])).toEqual([['access', 'overdue'], ['access', 'due_soon'], ['confirmation', 'on_time']]);
    expect((await listRequests(t.ctx, { state: 'closed' })).map(item => item.outcome)).toEqual(['partially_fulfilled']);
    const incidents = await listIncidents(t.ctx, {});
    expect(incidents.find(item => item.state === 'assessed')).toMatchObject({ relevantRisk: true, duties: [{ duty: 'authority', standing: 'done' }, { duty: 'subjects' }] });
    expect(incidents.find(item => item.state === 'open')).toMatchObject({ relevantRisk: null, duties: [{ duty: 'authority', standing: 'overdue' }, { duty: 'subjects', standing: 'overdue' }] });
    expect(await listConsents(t.ctx, {})).toEqual([expect.objectContaining({ purpose: 'internal_communication_image', state: 'given' })]);
    expect(await legalHolds(t.ctx, {})).toHaveLength(1);
    const { items: referrals } = await listEthicsReferrals(t.ctx, {});
    expect(referrals.map(item => [item.sourceArea, item.state, item.reporterShared])).toEqual([
      ['services', 'received', true],
      ['climate', 'received', false],
      ['intranet', 'taken_up', false],
    ]);

    await runDue(t.ctx);
    const [batch] = await disposalBatches(t.ctx, {});
    expect(batch).toMatchObject({ state: 'proposed', proposedBy: null, items: [{ activity: REQUESTS_ACTIVITY }] });
    expect((await listAuditTrail(t.ctx, {})).items.length).toBeGreaterThan(10);
  });
});
