/**
 * Acceptance, Document Templates and Policy Documents through the documents module's entry point: a
 * policy published to its member list, accepted through the route with the evidence kept, hashed
 * and chained; a new version that does not carry an Acceptance over; the typed errors (another
 * person, a machine, a superseded version, other text, no confirmation, a version conflict, a level
 * nobody provides); the pack raising a level; the database refusing to change an Acceptance;
 * templates with registered fields only and generated Documents; the Processing Registry
 * declaration; the demo; and the access cases of "who accepted".
 */
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { underDisposal } from '../../../server/kernel/audit';
import { evidenceChainEntry } from '../../../server/kernel/audit/schema';
import {
  type AcceptanceRequestView, type AcceptanceToShow, type PolicyStatus, acceptDocument, acceptanceEvidence, acceptanceStatus, acceptanceToShow, createPolicy,
  createTemplate, defineMergeField, generateDocument, getDocument, getTemplate, listPolicies, myAcceptances, pendingAcceptanceCount, pendingAcceptances,
  policyStatus, publishPolicyVersion, publishTemplateVersion, registerMergeField, registerSignatureProvider, removePolicyMember, requestAcceptance,
  storeDocument, storeVersion, withdrawAcceptanceRequest,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { demo } from '../../../server/kernel/documents/demo';
import { privacy } from '../../../server/kernel/documents/privacy';
import {
  acceptance, acceptanceRequest, document, documentGeneration, documentPolicy, documentTemplateVersion,
} from '../../../server/kernel/documents/schema';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import acceptRoute from '../../../server/api/huvela/ui/documents/acceptances/[requestId]/accept.post';
import showRoute from '../../../server/api/huvela/ui/documents/acceptances/[requestId].get';
import mineRoute from '../../../server/api/huvela/ui/documents/acceptances/mine.get';
import policyRoute from '../../../server/api/huvela/ui/documents/policies/[policyId].get';
import createPolicyRoute from '../../../server/api/huvela/ui/documents/policies/index.post';
import templatesRoute from '../../../server/api/huvela/ui/documents/templates/index.get';
import {
  type AccessSubject, type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor,
  recordTestAuditEvent, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const CAPABILITIES = ['huvela.documents.view', 'huvela.documents.manage'];
const CODE_OF_CONDUCT = 'Treat everyone with respect.\n\nReport any harassment to the ethics channel.';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/** A one-line PDF: what the content check accepts. */
const upload = (name: string, text: string) => ({ name, content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });

/** An Organization with the document types, a Legal Entity, Ana and Bruno in it, Ana's own Host User linked to her, and the test user holding a Grant over Documents. */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  const bruno = t.people.addRelationship({ name: 'Bruno Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  const anaUser = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, anaUser, ana.personId);
  const brunoUser = await t.asUser({ id: 'bruno' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, brunoUser, bruno.personId);
  return { legalEntityId: legalEntityId!, ana, bruno, anaUser, brunoUser };
}

async function publishCodeOfConduct(t: TestContext, legalEntityId: Id, list: readonly { relationshipId: Id }[]) {
  return createPolicy(t.ctx, { legalEntityId, title: 'Code of conduct', text: CODE_OF_CONDUCT, members: { list } });
}

const pendingOf = async (user: TestContext): Promise<AcceptanceRequestView> => {
  const [first] = await pendingAcceptances(user.ctx, {});
  if (!first) throw new Error('nothing pending');
  return first;
};

/** Accepts through the route, as a browser would: with its user agent and an address. */
async function acceptThroughRoute(user: TestContext, request: AcceptanceRequestView, shown: Pick<AcceptanceToShow, 'contentHash' | 'locale'>) {
  return user.request<AcceptanceRequestView>(acceptRoute, {
    method: 'POST',
    params: { requestId: request.id },
    body: { contentHash: shown.contentHash, locale: shown.locale, confirmed: true },
    headers: { 'if-match': `"${request.version}"`, 'user-agent': 'TestBrowser/1.0', 'x-forwarded-for': '203.0.113.7' },
  });
}

describe('a Policy Document', () => {
  it('asks its members, shows the exact text, and keeps the evidence of an Acceptance, hashed and chained', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno, anaUser } = await arrange(t);
    const policy = await expectAuditEvent(t, { action: 'documents.policy.created', subject: { kind: 'document_policy' } }, () =>
      publishCodeOfConduct(t, legalEntityId, [{ relationshipId: ana.relationshipId }, { relationshipId: bruno.relationshipId }]));
    expect(policy).toMatchObject({ title: 'Code of conduct', level: 'acknowledgement', versionNumber: 1, members: 2, accepted: 0 });
    expect((await myNotifications(anaUser.ctx, {})).items).toEqual([expect.objectContaining({ type: 'documents.acceptance_requested' })]);
    expect(await pendingAcceptanceCount(anaUser.ctx, {})).toBe(1);

    const request = await pendingOf(anaUser);
    expect(request).toMatchObject({ title: 'Code of conduct', type: 'policy', level: 'acknowledgement', state: 'pending', policyId: policy.id, personId: ana.personId });
    const shown = await acceptanceToShow(anaUser.ctx, { requestId: request.id, locale: 'en' });
    expect(shown.content.kind).toBe('html');
    const html = shown.content.kind === 'html' ? shown.content.html : '';
    expect(html).toContain('<p>Report any harassment to the ethics channel.</p>');
    expect(shown.contentHash).toBe(sha256(html));
    expect(shown).toMatchObject({ locale: 'en', builtIn: true, statement: expect.stringContaining('taken note') });
    await expect(acceptanceToShow(t.ctx, { requestId: request.id })).rejects.toMatchObject({ code: 'not_found' });

    const accepted = await acceptThroughRoute(anaUser, request, shown);
    expect(accepted).toMatchObject({ status: 200, body: { state: 'accepted', acceptance: { level: 'acknowledgement', contentHash: shown.contentHash, locale: 'en' } } });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('documents.acceptance.recorded');

    const evidence = await acceptanceEvidence(anaUser.ctx, { acceptanceId: accepted.body.acceptance!.id });
    expect(evidence).toMatchObject({
      personId: ana.personId,
      versionId: request.versionId,
      contentHash: shown.contentHash,
      statement: shown.statement,
      authenticationMethod: 'host_session',
      hostUserId: 'ana',
      userAgent: 'TestBrowser/1.0',
      addressHash: sha256(`huvela.acceptance.address:${t.organization.id}:203.0.113.7`),
      acceptedAt: '2026-11-14T12:00:00.000Z',
    });
    const [chained] = await t.db.select().from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.source, 'documents.acceptance'), eq(evidenceChainEntry.sourceId, evidence.id)));
    expect(chained).toMatchObject({ contentHash: evidence.evidenceHash, sequence: evidence.evidenceSequence });
    expect(await acceptanceEvidence(t.ctx, { acceptanceId: evidence.id })).toMatchObject({ id: evidence.id });

    const status = await policyStatus(t.ctx, { policyId: policy.id });
    expect(status.policy).toMatchObject({ members: 2, accepted: 1 });
    expect(status.members.map(member => [member.name, member.state])).toEqual([['Ana Teste', 'accepted'], ['Bruno Teste', 'pending']]);
    expect(await myAcceptances(anaUser.ctx, {})).toMatchObject({ linked: true, pending: [], accepted: [{ id: request.id }] });
    expect(await acceptanceStatus(t.ctx, { requestId: request.id })).toMatchObject({ state: 'accepted', acceptedAt: '2026-11-14T12:00:00.000Z' });
  });

  it('does not carry an Acceptance over to a new version, and refuses the superseded one', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno, anaUser, brunoUser } = await arrange(t);
    const policy = await publishCodeOfConduct(t, legalEntityId, [{ relationshipId: ana.relationshipId }, { relationshipId: bruno.relationshipId }]);
    const first = await pendingOf(anaUser);
    const shown = await acceptanceToShow(anaUser.ctx, { requestId: first.id });
    await acceptDocument(anaUser.ctx, { requestId: first.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: first.version });
    const brunoFirst = await pendingOf(brunoUser);

    await expect(publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'New text', reason: 'Clarified' }, { expectedVersion: policy.version + 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const second = await expectAuditEvent(t, { action: 'documents.policy.published', reason: 'Added the ethics channel address' }, () =>
      publishPolicyVersion(t.ctx, { policyId: policy.id, text: `${CODE_OF_CONDUCT}\n\nThe channel is ethics@example.test.`, reason: 'Added the ethics channel address' }, { expectedVersion: policy.version }));
    expect(second).toMatchObject({ versionNumber: 2, members: 2, accepted: 0 });

    const status = await policyStatus(t.ctx, { policyId: policy.id });
    expect(status.members.map(member => [member.name, member.state, member.acceptedEarlier])).toEqual([['Ana Teste', 'pending', true], ['Bruno Teste', 'pending', false]]);
    const brunoShown = await acceptanceToShow(brunoUser.ctx, { requestId: brunoFirst.id });
    await expect(acceptDocument(brunoUser.ctx, { requestId: brunoFirst.id, contentHash: brunoShown.contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.version_superseded' });
    expect((await acceptanceStatus(t.ctx, { requestId: brunoFirst.id })).state).toBe('superseded');

    const again = await pendingOf(anaUser);
    expect(again.versionId).not.toBe(first.versionId);
    const shownAgain = await acceptanceToShow(anaUser.ctx, { requestId: again.id });
    await expect(acceptDocument(anaUser.ctx, { requestId: again.id, contentHash: shown.contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.content_changed' });
    await acceptDocument(anaUser.ctx, { requestId: again.id, contentHash: shownAgain.contentHash, confirmed: true });
    expect((await listPolicies(t.ctx, {}))[0]).toMatchObject({ versionNumber: 2, accepted: 1 });

    const removed = await removePolicyMember(t.ctx, { policyId: policy.id, personId: bruno.personId }, { expectedVersion: second.version });
    expect(removed.members).toBe(1);
    expect(await pendingAcceptances(brunoUser.ctx, {})).toEqual([]);
  });

  it('refuses another person, a machine, an unconfirmed statement and a stale version', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, anaUser, brunoUser } = await arrange(t);
    await publishCodeOfConduct(t, legalEntityId, [{ relationshipId: ana.relationshipId }]);
    const request = await pendingOf(anaUser);
    const { contentHash } = await acceptanceToShow(anaUser.ctx, { requestId: request.id });
    await expect(acceptDocument(brunoUser.ctx, { requestId: request.id, contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_not_yours' });
    await expect(acceptDocument(t.ctx, { requestId: request.id, contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_requires_person' });
    const machine = await createTestContext({ organization: t.organization.id, permissions: 'all', machine: { id: 'key-1', label: 'Integration', actsAsUserId: 'ana' } });
    await expect(acceptDocument(machine.ctx, { requestId: request.id, contentHash, confirmed: true }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_requires_person' });
    await expect(acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: false }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.confirmation_required' });
    await expect(acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: true }, { expectedVersion: request.version + 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect(await t.db.select().from(acceptance).where(eq(acceptance.organizationId, t.organization.id))).toEqual([]);
    const done = await acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: true }, { expectedVersion: request.version });
    await expect(acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: true }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
    await expect(withdrawAcceptanceRequest(t.ctx, { requestId: done.id }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
  });

  it('is refused by the database when an Acceptance is changed or deleted', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, anaUser } = await arrange(t);
    await expectImmutable(t, acceptance);
    await expectImmutable(t, documentTemplateVersion);
    await expectImmutable(t, documentGeneration);
    await publishCodeOfConduct(t, legalEntityId, [{ relationshipId: ana.relationshipId }]);
    const request = await pendingOf(anaUser);
    const { contentHash } = await acceptanceToShow(anaUser.ctx, { requestId: request.id });
    const done = await acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: true });
    const refused = async (statement: PromiseLike<unknown>) => {
      const error = await Promise.resolve(statement).then(() => null, (failure: unknown) => failure);
      expect(String((error as { cause?: unknown } | null)?.cause ?? error)).toMatch(/immutable/);
    };
    await refused(t.db.update(acceptance).set({ statement: 'I agree to everything.' }).where(eq(acceptance.id, done.acceptance!.id)));
    await refused(t.db.delete(acceptance).where(eq(acceptance.id, done.acceptance!.id)));
  });
});

describe('asking for an Acceptance', () => {
  it('records nothing at the qualified level while no Signature Provider is registered', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana } = await arrange(t);
    const contract = await storeDocument(t.ctx, { type: 'employment_contract', relationshipId: ana.relationshipId, dataClass: 'employment', file: upload('c.pdf', 'contract') });
    await expect(requestAcceptance(t.ctx, { documentId: contract.id, personId: ana.personId, level: 'qualified_signature' }))
      .rejects.toMatchObject({ code: 'unsupported', i18nKey: 'huvela.acceptance.errors.signature_provider_unavailable' });
    await expect(createPolicy(t.ctx, { legalEntityId, title: 'Signed policy', text: 'Text', level: 'qualified_signature', members: { list: [{ relationshipId: ana.relationshipId }] } }))
      .rejects.toMatchObject({ code: 'unsupported' });
    expect(await t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.organizationId, t.organization.id))).toEqual([]);
    expect(await t.db.select().from(documentPolicy).where(eq(documentPolicy.organizationId, t.organization.id))).toEqual([]);

    const started: string[] = [];
    const unregister = registerSignatureProvider({
      key: 'fake-icp',
      levels: ['qualified_signature'],
      start: async (_ctx, input) => {
        started.push(input.contentHash);
        return { reference: 'envelope-1' };
      },
    });
    try {
      const asked = await requestAcceptance(t.ctx, { documentId: contract.id, personId: ana.personId, level: 'qualified_signature' });
      expect(asked).toMatchObject({ level: 'qualified_signature', state: 'pending' });
      expect(started).toEqual([contract.current!.sha256]);
      const [row] = await t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.id, asked.id));
      expect(row).toMatchObject({ providerKey: 'fake-icp', providerReference: 'envelope-1' });
    }
    finally {
      unregister();
    }
  });

  it('asks for the agreed value, refuses another person\'s Document, and is withdrawn while pending', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno, anaUser } = await arrange(t);
    const split = await storeDocument(t.ctx, { type: 'other', relationshipId: ana.relationshipId, dataClass: 'employment', title: 'Vacation split', file: upload('v.pdf', 'split') });
    await expect(requestAcceptance(t.ctx, { documentId: split.id, personId: bruno.personId })).rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.document_of_another_person' });
    const asked = await expectAuditEvent(t, { action: 'documents.acceptance.requested', subject: { kind: 'acceptance_request' } }, () =>
      requestAcceptance(t.ctx, { documentId: split.id, personId: ana.personId, level: 'simple_signature', agreedValue: '20 + 10 days' }));
    const shown = await acceptanceToShow(anaUser.ctx, { requestId: asked.id, locale: 'pt-br' });
    expect(shown.statement).toMatch(/assinando-o eletronicamente\. Valor acordado: 20 \+ 10 days$/);
    expect(shown.content).toMatchObject({ kind: 'file', fileName: 'v.pdf', link: { disposition: 'attachment' } });
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.documents.manage'] });
    await expect(withdrawAcceptanceRequest(outsider.ctx, { requestId: asked.id })).rejects.toMatchObject({ code: 'no_access' });
    const withdrawn = await withdrawAcceptanceRequest(t.ctx, { requestId: asked.id, reason: 'Agreed on paper' }, { expectedVersion: asked.version });
    expect(withdrawn.state).toBe('withdrawn');

    const again = await requestAcceptance(t.ctx, { documentId: split.id, personId: ana.personId, level: 'simple_signature', agreedValue: '20 + 10 days' });
    await storeVersion(t.ctx, { documentId: split.id, file: upload('v2.pdf', 'split 2'), reason: 'Dates moved' });
    expect((await acceptanceStatus(t.ctx, { requestId: again.id })).state).toBe('superseded');
  });

  it('is raised to the Country Pack\'s minimum for the type', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: CAPABILITIES });
    const brazil = await createLegalEntity(t.ctx, {
      country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('acceptance-test'), 1), legalName: 'Aceite Teste Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const carla = t.people.addRelationship({ name: 'Carla Teste', legalEntityId: brazil.id, start: day('2024-01-02') });
    const amendment = await storeDocument(t.ctx, { type: 'contract_amendment', relationshipId: carla.relationshipId, dataClass: 'employment', file: upload('a.pdf', 'amendment') });
    expect(await requestAcceptance(t.ctx, { documentId: amendment.id, personId: carla.personId, level: 'acknowledgement' })).toMatchObject({ level: 'simple_signature' });
    const other = await storeDocument(t.ctx, { type: 'other', relationshipId: carla.relationshipId, dataClass: 'employment', file: upload('o.pdf', 'other') });
    expect(await requestAcceptance(t.ctx, { documentId: other.id, personId: carla.personId })).toMatchObject({ level: 'acknowledgement' });
  });
});

describe('Document Templates', () => {
  const offer = 'Dear {{ person.name }},\n\n{{ legal_entity.name }} offers you the role of {{ offer.role }} from {{ document.date }}.';

  it('names registered fields only, never changes a published version, and generates a Document with its snapshot', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const unregister = registerMergeField(defineMergeField({ key: 'offer.role', labelKey: 'huvela.acceptance.fields.person_name', dataClass: 'employment' }));
    try {
      await expect(createTemplate(t.ctx, { code: 'offer', name: 'Offer', dataClass: 'employment', title: 'Offer', body: 'Pay {{ salary * 2 }}' }))
        .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.merge_expression_refused' });
      await expect(createTemplate(t.ctx, { code: 'offer', name: 'Offer', dataClass: 'employment', title: 'Offer', body: 'Pay {{ person.salary }}' }))
        .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.merge_field_unknown', params: { at: 'person.salary' } });
      await expect(createTemplate(t.ctx, { code: 'offer', name: 'Offer', dataClass: 'directory', title: 'Offer', body: offer }))
        .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.merge_field_class' });
      const template = await expectAuditEvent(t, { action: 'documents.template.created', subject: { kind: 'document_template' } }, () =>
        createTemplate(t.ctx, { code: 'offer', name: 'Offer letter', dataClass: 'employment', title: 'Offer letter', body: offer }));
      expect(template.current).toMatchObject({ number: 1, fields: ['person.name', 'legal_entity.name', 'offer.role', 'document.date'] });
      await expect(createTemplate(t.ctx, { code: 'offer', name: 'Again', dataClass: 'employment', title: 'T', body: 'x' })).rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.template_code_taken' });

      const second = await publishTemplateVersion(t.ctx, { templateId: template.id, title: 'Offer letter', body: `${offer}\n\nWelcome.` }, { expectedVersion: template.version });
      expect(second.versions.map(version => version.number)).toEqual([2, 1]);
      await expect(t.db.update(documentTemplateVersion).set({ body: 'changed' }).where(eq(documentTemplateVersion.id, template.current!.id))).rejects.toThrow();

      await expect(generateDocument(t.ctx, { templateId: template.id, relationshipId: ana.relationshipId }))
        .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.merge_value_missing', params: { at: 'offer.role' } });
      await expect(generateDocument(t.ctx, { templateId: template.id, relationshipId: ana.relationshipId, values: { 'offer.role': 'Analyst', 'person.name': 'Someone else' } }))
        .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.merge_value_not_expected' });
      const generated = await expectAuditEvent(t, { action: 'documents.document.generated', subject: { kind: 'document' } }, () =>
        generateDocument(t.ctx, { templateId: template.id, templateVersionId: template.current!.id, relationshipId: ana.relationshipId, values: { 'offer.role': 'Analyst <b>' } }));
      expect(generated).toMatchObject({ type: 'generated_letter', state: 'issued', current: { origin: 'generated', mediaType: 'text/html', fileName: 'offer.html' } });
      const [generation] = await t.db.select().from(documentGeneration).where(eq(documentGeneration.versionId, generated.current!.id));
      expect(generation).toMatchObject({
        templateVersionId: template.current!.id,
        rendererVersion: 'html-1',
        inputSnapshot: { 'person.name': 'Ana Teste', 'legal_entity.name': expect.stringMatching(/^Test Company/), 'offer.role': 'Analyst <b>', 'document.date': '2026-11-14' },
      });
      expect((await getTemplate(t.ctx, { templateId: template.id })).versionCount).toBe(2);
      expect(await t.request(templatesRoute, { method: 'GET' })).toMatchObject({ status: 200, body: [{ code: 'offer' }] });
    }
    finally {
      unregister();
    }
  });

  it('needs the templates Permission', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    await expect(createTemplate(t.ctx, { code: 'letter', name: 'Letter', dataClass: 'directory', title: 'Letter', body: 'Hello' })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('routes', () => {
  it('creates a policy and lists the viewer\'s Acceptances through the screens API', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, anaUser } = await arrange(t);
    const created = await t.request(createPolicyRoute, { method: 'POST', body: { legalEntityId, title: 'Remote work', text: 'Work from anywhere.', members: { list: [{ relationshipId: ana.relationshipId }] } } });
    expect(created).toMatchObject({ status: 201, body: { title: 'Remote work', members: 1 } });
    const mine = await anaUser.request<{ pending: AcceptanceRequestView[] }>(mineRoute, { method: 'GET' });
    expect(mine).toMatchObject({ status: 200, body: { linked: true, pending: [{ title: 'Remote work' }] } });
    const requestId = mine.body.pending[0]!.id;
    expect(await anaUser.request(showRoute, { method: 'GET', params: { requestId }, query: { locale: 'es' } })).toMatchObject({ status: 200, body: { locale: 'es', content: { kind: 'html' } } });
    expect(await anaUser.request(acceptRoute, { method: 'POST', params: { requestId }, body: { contentHash: 'abc', confirmed: true } })).toMatchObject({ status: 400 });
  });
});

describe('the Processing Registry declaration', () => {
  it('exports a Person\'s Acceptances and erases them with their requests under the Legal Entity disposed of', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, anaUser } = await arrange(t);
    await publishCodeOfConduct(t, legalEntityId, [{ relationshipId: ana.relationshipId }]);
    const request = await pendingOf(anaUser);
    const { contentHash } = await acceptanceToShow(anaUser.ctx, { requestId: request.id });
    await acceptDocument(anaUser.ctx, { requestId: request.id, contentHash, confirmed: true });
    const declaration = privacy.find(item => item.activity === 'documents.acceptance')!;
    const exportOf = defineQuery('test.acceptancesExport', async (ctx, input: { personId: Id }) => declaration.export(ctx, input.personId));
    expect(await exportOf(t.ctx, { personId: ana.personId })).toMatchObject({ acceptances: [{ id: request.id, state: 'accepted' }] });
    const dispose = defineCommand('test.acceptancesDispose', async (ctx, input: { personId: Id }) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, () => declaration.erase(ctx, input.personId, { legalEntityId }));
    });
    await dispose(t.ctx, { personId: ana.personId });
    expect(await t.db.select().from(acceptance).where(eq(acceptance.organizationId, t.organization.id))).toEqual([]);
    expect(await t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.organizationId, t.organization.id))).toEqual([]);
  });
});

describe('the demo', () => {
  it('has a policy with pending and completed Acceptances across the cast, and a template with a generated Document', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: CAPABILITIES });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: demo! }] });
    const [policy] = await listPolicies(t.ctx, {});
    expect(policy!.members).toBeGreaterThan(policy!.accepted);
    expect(policy!.accepted).toBeGreaterThan(0);
    const requests = await t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.organizationId, t.organization.id));
    expect(new Set(requests.filter(row => row.policyId !== null).map(row => row.state))).toEqual(new Set(['pending', 'accepted', 'superseded', 'withdrawn']));
    // The systems policy has two versions and people in every follow-up state but `kiosk_only`.
    const systems = (await listPolicies(t.ctx, {})).find(item => item.title === 'Política de uso de sistemas e equipamentos');
    const [current, earlier] = (await policyStatus(t.ctx, { policyId: systems!.id })).versions;
    expect(current).toMatchObject({ number: 2, current: true });
    expect(current!.counts.accepted).toBeGreaterThan(0);
    expect(current!.counts.not_applicable).toBe(1);
    expect(current!.counts.pending + current!.counts.no_sign_in).toBeGreaterThan(0);
    expect(earlier).toMatchObject({ number: 1, current: false });
    expect(earlier!.counts.not_applicable).toBe(1);
    const generated = await t.db.select().from(documentGeneration).where(eq(documentGeneration.organizationId, t.organization.id));
    expect(generated).toHaveLength(1);
    const [row] = await t.db.select().from(document).where(eq(document.id, generated[0]!.documentId));
    expect((await getDocument(t.ctx, { id: row!.id })).current).toMatchObject({ origin: 'generated', mediaType: 'text/html' });
  });
});

/** A policy whose member list is the matrix's subject. */
async function policyAbout(t: TestContext, subject: AccessSubject) {
  await ensureDefaults(t.ctx);
  return publishCodeOfConduct(t, subject.legalEntityId, [{ relationshipId: subject.relationshipId }]);
}

describeAccessCases({
  name: 'GET /api/huvela/ui/documents/policies/[policyId]',
  route: policyRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const policy = await createPolicy(t.ctx, { legalEntityId: legalEntityId!, title: 'Matrix policy', text: 'Text', members: { list: [] } });
    return { method: 'GET', params: { policyId: policy.id } };
  },
  population: {
    capability: 'huvela.documents.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const policy = await policyAbout(t, subject);
      return { request: { method: 'GET', params: { policyId: policy.id } } };
    },
  },
});

describe('who accepted, as a reader of one Legal Entity', () => {
  it('lists only the members inside the reader\'s population', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: CAPABILITIES });
    const [first, second] = await testLegalEntities(t, 2);
    const inside = t.people.addRelationship({ name: 'Inside Person', legalEntityId: first!, start: day('2024-01-02') });
    const outside = t.people.addRelationship({ name: 'Outside Person', legalEntityId: second!, start: day('2024-01-02') });
    const policy = await publishCodeOfConduct(t, first!, [{ relationshipId: inside.relationshipId }, { relationshipId: outside.relationshipId }]);
    const reader = await t.asUser({ id: 'reader' }, { permissions: 'all' });
    await grantFor(t, reader, { capabilities: ['huvela.documents.view'], legalEntityIds: [first!] });
    const response = await reader.request<PolicyStatus>(policyRoute, { method: 'GET', params: { policyId: policy.id } });
    expect(response.body.members.map(member => member.name)).toEqual(['Inside Person']);
  });
});
