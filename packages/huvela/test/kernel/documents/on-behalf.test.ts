/**
 * Acceptances recorded on behalf from a hand-signed copy, ceremonies that complete several
 * Acceptances at once, and the Required Signers of a Document Version, through the documents
 * module's entry point: the recorder and the scan kept; a refusal and an inability recorded and
 * left not accepted; a bundle of three completed in one gesture, each with its own hash, refused as
 * a whole when one is no longer pending; a bundle on one signed copy; required signers pending and
 * signed by each means; the typed errors, the audit events and the Evidence entries; the immutable
 * rows; the Processing Registry declaration; the demo; and the access cases of the signers' read.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import { underDisposal } from '../../../server/kernel/audit';
import { evidenceChainEntry } from '../../../server/kernel/audit/schema';
import {
  type AcceptanceRequestView, type BundleResult, type BundleToShow, type SignerStates, acceptBundle, acceptDocument, acceptanceBundleToShow, acceptanceEvidence,
  acceptanceStatus, acceptanceToShow, getDocument, recordAcceptanceOnBehalf, recordOnBehalfFor, recordSignature, requestAcceptance, requireSigners, signerFacts,
  signerStates, storeDocument, storeVersion, withdrawAcceptanceRequest,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { demo } from '../../../server/kernel/documents/demo';
import { privacy } from '../../../server/kernel/documents/privacy';
import { acceptance, acceptanceOnBehalf, acceptanceRequest, document, documentSigner } from '../../../server/kernel/documents/schema';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import ceremonyOnBehalfRoute from '../../../server/api/huvela/ui/documents/acceptances/ceremony/on-behalf.post';
import ceremonyShowRoute from '../../../server/api/huvela/ui/documents/acceptances/ceremony.get';
import ceremonyRoute from '../../../server/api/huvela/ui/documents/acceptances/ceremony.post';
import onBehalfRoute from '../../../server/api/huvela/ui/documents/acceptances/[requestId]/on-behalf.post';
import signatureRoute from '../../../server/api/huvela/ui/documents/signers/[signerId]/signature.post';
import signersRoute from '../../../server/api/huvela/ui/documents/versions/[versionId]/signers.get';
import requireSignersRoute from '../../../server/api/huvela/ui/documents/versions/[versionId]/signers.post';
import {
  type AccessSubject, type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor,
  recordTestAuditEvent, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const CAPABILITIES = ['huvela.documents.view', 'huvela.documents.manage'];

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/** A one-line PDF: what the content check accepts. */
const upload = (name: string, text: string) => ({ name, content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });

const userIdOf = (t: TestContext): string => (t.ctx.actor.kind === 'user' ? t.ctx.actor.userId : '');

/** An Organization with the document types, Ana and Bruno, Ana's own Host User, and the test user holding a Grant over Documents. */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  const bruno = t.people.addRelationship({ name: 'Bruno Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  const anaUser = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, anaUser, ana.personId);
  return { legalEntityId: legalEntityId!, ana, bruno, anaUser };
}

/** A Document about a relationship, with an Acceptance asked of its Person. */
async function asked(t: TestContext, relationshipId: Id, personId: Id, title: string, options: { dataClass?: 'employment' | 'health_occupational'; level?: 'acknowledgement' | 'simple_signature' } = {}) {
  const stored = await storeDocument(t.ctx, { type: 'other', relationshipId, dataClass: options.dataClass ?? 'employment', title, file: upload(`${title}.pdf`, title) });
  const request = await requestAcceptance(t.ctx, { documentId: stored.id, personId, level: options.level ?? 'acknowledgement' });
  return { document: stored, request };
}

const factsOf = defineQuery('test.signerFacts', async (ctx, input: { versionIds: Id[] }) => signerFacts(ctx, input));

const eventsOf = (t: TestContext, type: string) => t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));

describe('an Acceptance recorded on behalf', () => {
  it('completes the request from the scanned copy, naming the recorder, chained as Evidence', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const { request } = await asked(t, ana.relationshipId, ana.personId, 'Termo de responsabilidade', { level: 'simple_signature' });

    const recorded = await expectAuditEvent(t, { action: 'documents.acceptance.recorded_on_behalf', subject: { kind: 'acceptance' } }, () =>
      recordAcceptanceOnBehalf(t.ctx, {
        acceptanceId: request.id,
        outcome: 'signed',
        signedDocument: { file: upload('termo-assinado.pdf', 'signed term'), title: 'Termo assinado' },
        signedOn: day('2026-11-13'),
        witnesses: ['  Carla Testemunha ', ''],
      }, { expectedVersion: request.version }));
    expect(recorded).toMatchObject({ state: 'accepted', acceptance: { level: 'simple_signature', contentHash: request.contentHash } });

    const evidence = await acceptanceEvidence(t.ctx, { acceptanceId: recorded.acceptance!.id });
    expect(evidence).toMatchObject({ authenticationMethod: 'recorded_on_behalf', hostUserId: userIdOf(t), addressHash: null, userAgent: null, bundleId: null });
    const [paper] = await t.db.select().from(acceptanceOnBehalf).where(eq(acceptanceOnBehalf.id, evidence.onBehalfId!));
    expect(paper).toMatchObject({ requestId: request.id, outcome: 'signed', recordedBy: userIdOf(t), signedOn: '2026-11-13', witnesses: ['Carla Testemunha'] });
    const scan = await getDocument(t.ctx, { id: paper!.signedDocumentId! });
    expect(scan).toMatchObject({ type: 'signed_copy', personId: ana.personId, dataClass: 'employment', title: 'Termo assinado', state: 'issued' });
    expect(paper!.signedHash).toBe(scan.current!.sha256);

    const [chained] = await t.db.select().from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.source, 'documents.acceptance_on_behalf'), eq(evidenceChainEntry.sourceId, paper!.id)));
    expect(chained).toMatchObject({ contentHash: paper!.evidenceHash, sequence: paper!.evidenceSequence });
    expect(await eventsOf(t, 'documents.acceptance.recorded.v1')).toHaveLength(1);
  });

  it('records a refusal and an inability, and leaves both not accepted', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno } = await arrange(t);
    const card = await asked(t, ana.relationshipId, ana.personId, 'Ficha de EPI');
    const term = await asked(t, bruno.relationshipId, bruno.personId, 'Termo de uniforme');

    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: card.request.id, outcome: 'refused' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.note_required' });
    const refused = await expectAuditEvent(t, { action: 'documents.acceptance.declined', subject: { kind: 'acceptance_request', id: card.request.id } }, () =>
      recordAcceptanceOnBehalf(t.ctx, { acceptanceId: card.request.id, outcome: 'refused', note: 'Disse que só assina com o sindicato.', witnesses: ['Carla', 'Davi'] }));
    expect(refused).toMatchObject({ state: 'refused', acceptance: null });
    const unable = await recordAcceptanceOnBehalf(t.ctx, { acceptanceId: term.request.id, outcome: 'unable', note: 'Mão direita imobilizada.' });
    expect(unable.state).toBe('unable');
    expect(await acceptanceStatus(t.ctx, { requestId: card.request.id })).toMatchObject({ state: 'refused', acceptanceId: null });
    expect(await t.db.select().from(acceptance).where(eq(acceptance.organizationId, t.organization.id))).toEqual([]);
    const declined = await eventsOf(t, 'documents.acceptance.declined.v1');
    expect(declined.map(event => event.data)).toEqual(expect.arrayContaining([expect.objectContaining({ requestId: card.request.id, outcome: 'refused' })]));

    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: card.request.id, outcome: 'signed', signedDocument: { file: upload('s.pdf', 's') } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
  });

  it('refuses a signature without the copy, a future date, the Person themself, a stale version and a reader without manage', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno } = await arrange(t);
    const { request } = await asked(t, ana.relationshipId, ana.personId, 'Termo');
    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: request.id, outcome: 'signed' }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.signed_copy_required' });
    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: request.id, outcome: 'signed', signedDocument: { file: upload('s.pdf', 's') }, signedOn: day('2026-12-01') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.signed_on_future' });
    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: request.id, outcome: 'refused', note: 'x' }, { expectedVersion: request.version + 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.documents.manage'] });
    await expect(recordAcceptanceOnBehalf(outsider.ctx, { acceptanceId: request.id, outcome: 'refused', note: 'x' })).rejects.toMatchObject({ code: 'no_access' });
    const brunos = await asked(t, bruno.relationshipId, bruno.personId, 'Termo do Bruno');
    const self = await t.asUser({ id: 'bruno-hr' }, { permissions: 'all' });
    await linkFor(t, self, bruno.personId);
    await grantFor(t, self, { capabilities: CAPABILITIES });
    await expect(recordAcceptanceOnBehalf(self.ctx, { acceptanceId: brunos.request.id, outcome: 'signed', signedDocument: { file: upload('s.pdf', 's') } }))
      .rejects.toMatchObject({ code: 'no_access' });
    const viaOwner = defineCommand('test.ownerRecordsOnBehalf', async (ctx, input: { ids: Id[] }) => {
      await recordTestAuditEvent(ctx);
      return recordOnBehalfFor(ctx, { acceptanceIds: input.ids, outcome: 'signed', signedDocument: { file: upload('s.pdf', 's') } });
    });
    await expect(viaOwner(self.ctx, { ids: [brunos.request.id] }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.on_behalf_of_self' });
    await storeVersion(t.ctx, { documentId: request.documentId, file: upload('v2.pdf', 'v2'), reason: 'Corrected' });
    await expect(recordAcceptanceOnBehalf(t.ctx, { acceptanceId: request.id, outcome: 'refused', note: 'x' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.version_superseded' });
    expect(await t.db.select().from(acceptanceOnBehalf).where(eq(acceptanceOnBehalf.organizationId, t.organization.id))).toEqual([]);
  });

  it('is recorded through the route', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const { request } = await asked(t, ana.relationshipId, ana.personId, 'Termo');
    const response = await t.request<AcceptanceRequestView>(onBehalfRoute, {
      method: 'POST',
      params: { requestId: request.id },
      body: { outcome: 'signed', signedDocument: { file: upload('t.pdf', 'term') } },
      headers: { 'if-match': `"${request.version}"` },
    });
    expect(response).toMatchObject({ status: 200, body: { state: 'accepted' } });
  });
});

describe('a ceremony', () => {
  async function threePending(t: TestContext, relationshipId: Id, personId: Id) {
    return [
      await asked(t, relationshipId, personId, 'Ficha de EPI'),
      await asked(t, relationshipId, personId, 'Termo de responsabilidade', { level: 'simple_signature' }),
      await asked(t, relationshipId, personId, 'Uniformes'),
    ];
  }

  it('completes three Acceptances in one gesture, each with its own statement and hash', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, anaUser } = await arrange(t);
    const three = await threePending(t, ana.relationshipId, ana.personId);
    const ids = three.map(item => item.request.id);

    const shown = await anaUser.request<BundleToShow>(ceremonyShowRoute, { method: 'GET', query: { ids: ids.join(','), locale: 'en' } });
    expect(shown.status).toBe(200);
    expect(shown.body.items.map(item => item.request.id)).toEqual(ids);
    expect(shown.body.items[1]!.statement).toContain('signing it electronically');
    await expect(acceptanceBundleToShow(t.ctx, { acceptanceIds: ids })).rejects.toMatchObject({ code: 'not_found' });

    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: ids, ceremony: { means: 'in_app', hash: '0'.repeat(64), locale: 'en', confirmed: true } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.content_changed' });
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: ids, ceremony: { means: 'in_app', hash: shown.body.hash, locale: 'en', confirmed: false } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.confirmation_required' });
    await expect(acceptBundle(t.ctx, { acceptanceIds: ids, ceremony: { means: 'in_app', hash: shown.body.hash, locale: 'en', confirmed: true } }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_requires_person' });

    const before = (await auditEventsOf(t)).length;
    const done = await anaUser.request<BundleResult>(ceremonyRoute, { method: 'POST', body: { acceptanceIds: ids, hash: shown.body.hash, locale: 'en', confirmed: true } });
    expect(done.status).toBe(200);
    expect(done.body.requests.map(item => item.state)).toEqual(['accepted', 'accepted', 'accepted']);
    const recorded = (await auditEventsOf(t)).slice(before).filter(event => event.action === 'documents.acceptance.recorded');
    expect(recorded).toHaveLength(3);

    const rows = await t.db.select().from(acceptance).where(inArray(acceptance.requestId, ids));
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(row => row.bundleId))).toEqual(new Set([done.body.bundleId]));
    expect(new Set(rows.map(row => row.ceremonyHash))).toEqual(new Set([shown.body.hash]));
    expect(new Set(rows.map(row => row.contentHash)).size).toBe(3);
    expect(new Set(rows.map(row => row.evidenceHash)).size).toBe(3);
    for (const item of three) expect(rows.find(row => row.requestId === item.request.id)!.contentHash).toBe(item.request.contentHash);
    expect(rows.map(row => row.statement)).toEqual(expect.arrayContaining([expect.stringContaining('signing it electronically'), expect.stringContaining('taken note')]));
    expect(await eventsOf(t, 'documents.acceptance.recorded.v1')).toHaveLength(3);
  });

  it('fails as a whole when one request is no longer pending, or is another person\'s', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno, anaUser } = await arrange(t);
    const three = await threePending(t, ana.relationshipId, ana.personId);
    const ids = three.map(item => item.request.id);
    const shown = await acceptanceBundleToShow(anaUser.ctx, { acceptanceIds: ids, locale: 'pt-br' });
    await withdrawAcceptanceRequest(t.ctx, { requestId: ids[2]! });
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: ids, ceremony: { means: 'in_app', hash: shown.hash, locale: 'pt-br', confirmed: true } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
    expect(await t.db.select().from(acceptance).where(inArray(acceptance.requestId, ids))).toEqual([]);
    expect((await acceptanceStatus(t.ctx, { requestId: ids[0]! })).state).toBe('pending');

    const brunos = await asked(t, bruno.relationshipId, bruno.personId, 'Outro');
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: [ids[0]!, brunos.request.id], ceremony: { means: 'in_app', hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.acceptance.errors.acceptance_not_yours' });
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: [], ceremony: { means: 'in_app', hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.bundle_empty' });
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: [ids[0]!, ids[0]!], ceremony: { means: 'in_app', hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.bundle_repeated' });
    // Accepting one alone in the meantime changes the ceremony: the rest needs a new one.
    const single = await acceptanceToShow(anaUser.ctx, { requestId: ids[0]! });
    await acceptDocument(anaUser.ctx, { requestId: ids[0]!, contentHash: single.contentHash, confirmed: true });
    await expect(acceptBundle(anaUser.ctx, { acceptanceIds: ids.slice(0, 2), ceremony: { means: 'in_app', hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.acceptance_closed' });
  });

  it('attaches one signed copy to every request on the Person\'s behalf', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno } = await arrange(t);
    const three = await threePending(t, ana.relationshipId, ana.personId);
    const ids = three.map(item => item.request.id);
    const brunos = await asked(t, bruno.relationshipId, bruno.personId, 'Outro');
    await expect(acceptBundle(t.ctx, { acceptanceIds: [ids[0]!, brunos.request.id], ceremony: { means: 'on_behalf', outcome: 'signed', signedDocument: { file: upload('a.pdf', 'a') } } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.bundle_of_several_people' });

    const done = await t.request<BundleResult>(ceremonyOnBehalfRoute, {
      method: 'POST',
      body: { acceptanceIds: ids, outcome: 'signed', signedDocument: { file: upload('entrega-assinada.pdf', 'signed printout'), title: 'Entrega assinada' } },
    });
    expect(done).toMatchObject({ status: 200, body: { requests: [{ state: 'accepted' }, { state: 'accepted' }, { state: 'accepted' }] } });
    const paper = await t.db.select().from(acceptanceOnBehalf).where(inArray(acceptanceOnBehalf.requestId, ids));
    expect(paper).toHaveLength(3);
    expect(new Set(paper.map(row => row.signedDocumentId)).size).toBe(1);
    expect(new Set(paper.map(row => row.bundleId))).toEqual(new Set([done.body.bundleId]));
    const scans = await t.db.select().from(document).where(and(eq(document.organizationId, t.organization.id), eq(document.typeCode, 'signed_copy')));
    expect(scans).toHaveLength(1);
    const rows = await t.db.select().from(acceptance).where(inArray(acceptance.requestId, ids));
    expect(rows.map(row => row.authenticationMethod)).toEqual(['recorded_on_behalf', 'recorded_on_behalf', 'recorded_on_behalf']);
    expect(new Set(rows.map(row => row.contentHash)).size).toBe(3);
  });

  it('asks which class the signed copy holds when the requests differ, and serves an owning module without the documents Permission', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const card = await asked(t, ana.relationshipId, ana.personId, 'Ficha de EPI', { dataClass: 'health_occupational' });
    const term = await asked(t, ana.relationshipId, ana.personId, 'Termo');
    const ids = [card.request.id, term.request.id];
    await expect(acceptBundle(t.ctx, { acceptanceIds: ids, ceremony: { means: 'on_behalf', outcome: 'signed', signedDocument: { file: upload('a.pdf', 'a') } } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.signed_copy_class_required' });

    const clerk = await t.asUser({ id: 'clerk' }, { permissions: ['huvela.self.use'] });
    const viaOwner = defineCommand('test.issuanceConfirmOnBehalf', async (ctx, input: { ids: Id[] }) => {
      await recordTestAuditEvent(ctx);
      return recordOnBehalfFor(ctx, { acceptanceIds: input.ids, outcome: 'signed', signedDocument: { file: upload('a.pdf', 'a'), dataClass: 'health_occupational' } });
    });
    const views = await viaOwner(clerk.ctx, { ids });
    expect(views.map(view => view.state)).toEqual(['accepted', 'accepted']);
    const paper = await t.db.select().from(acceptanceOnBehalf).where(inArray(acceptanceOnBehalf.requestId, ids));
    expect(paper.map(row => row.recordedBy)).toEqual(['clerk', 'clerk']);
    expect(new Set(paper.map(row => row.bundleId)).size).toBe(1);
  });
});

describe('Required Signers', () => {
  it('asks the Persons, names the external party, and follows each signer to signed by its means', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, bruno, anaUser } = await arrange(t);
    const certificate = await storeDocument(t.ctx, { type: 'training_certificate', relationshipId: ana.relationshipId, dataClass: 'employment', title: 'Certificado NR-35', file: upload('nr35.pdf', 'certificate') });
    const versionId = certificate.current!.id;

    const required = await expectAuditEvent(t, { action: 'documents.signers.required', subject: { kind: 'document_signer' } }, () =>
      requireSigners(t.ctx, {
        versionId,
        signers: [
          { role: 'worker', relationshipId: ana.relationshipId },
          { role: 'technical_responsible', personId: bruno.personId },
          { role: 'training_entity', external: { name: 'Escola Técnica Fictícia' } },
        ],
      }));
    expect(required).toMatchObject({ documentId: certificate.id, versionId, complete: false });
    expect(required.signers.map(signer => [signer.position, signer.role, signer.state])).toEqual([
      [1, 'worker', 'pending'],
      [2, 'technical_responsible', 'pending'],
      [3, 'training_entity', 'pending'],
    ]);
    await expect(requireSigners(t.ctx, { versionId, signers: [{ role: 'worker', personId: ana.personId }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.signer_repeated' });
    await expect(requireSigners(t.ctx, { versionId, signers: [{ role: 'Worker!', personId: bruno.personId }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.signer_role_invalid' });

    // The worker signs in the app, through the Acceptance Request in their Inbox.
    const workerRequest = required.signers[0]!.requestId!;
    expect((await acceptanceStatus(t.ctx, { requestId: workerRequest })).level).toBe('simple_signature');
    const shown = await acceptanceToShow(anaUser.ctx, { requestId: workerRequest });
    await acceptDocument(anaUser.ctx, { requestId: workerRequest, contentHash: shown.contentHash, confirmed: true });
    // The training entity signs on paper.
    const school = required.signers[2]!;
    const afterSchool = await expectAuditEvent(t, { action: 'documents.signer.signed_on_behalf', subject: { kind: 'document_signer', id: school.id } }, () =>
      t.request<SignerStates>(signatureRoute, { method: 'POST', params: { signerId: school.id }, body: { outcome: 'signed', signedDocument: { file: upload('escola.pdf', 'school') } } }));
    expect(afterSchool.status).toBe(200);
    // The technical responsible signs on paper too.
    const states = await recordSignature(t.ctx, { signerId: required.signers[1]!.id, means: 'on_behalf', outcome: 'signed', signedDocument: { file: upload('rt.pdf', 'rt') } });
    expect(states.signers.map(signer => [signer.role, signer.state, signer.means])).toEqual([
      ['worker', 'signed', 'in_app'],
      ['technical_responsible', 'signed', 'on_behalf'],
      ['training_entity', 'signed', 'on_behalf'],
    ]);
    expect(states.complete).toBe(true);
    expect(states.signers[2]!.onBehalf).toMatchObject({ outcome: 'signed', recordedBy: userIdOf(t) });

    expect(await t.request(signersRoute, { method: 'GET', params: { versionId } })).toMatchObject({ status: 200, body: { complete: true } });
    expect(await factsOf(t.ctx, { versionIds: [versionId] })).toEqual([expect.objectContaining({ documentId: certificate.id, complete: true })]);
  });

  it('records a declined signer, takes signers only on the version in force, and reads superseded after a new version', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const certificate = await storeDocument(t.ctx, { type: 'training_certificate', relationshipId: ana.relationshipId, dataClass: 'employment', file: upload('c.pdf', 'c') });
    const versionId = certificate.current!.id;
    const response = await t.request<SignerStates>(requireSignersRoute, {
      method: 'POST',
      params: { versionId },
      body: { signers: [{ role: 'worker', relationshipId: ana.relationshipId }, { role: 'school', external: { name: 'Escola' } }] },
    });
    expect(response.status).toBe(201);
    const [worker, school] = response.body.signers;
    const refused = await recordSignature(t.ctx, { signerId: worker!.id, means: 'on_behalf', outcome: 'refused', note: 'Não concordou com a carga horária.' });
    expect(refused.signers[0]).toMatchObject({ state: 'refused', means: 'on_behalf' });
    expect(refused.complete).toBe(false);
    await expect(recordSignature(t.ctx, { signerId: school!.id, means: 'on_behalf', outcome: 'signed' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.signed_copy_required' });

    await storeVersion(t.ctx, { documentId: certificate.id, file: upload('c2.pdf', 'c2'), reason: 'Carga horária corrigida' });
    await expect(requireSigners(t.ctx, { versionId, signers: [{ role: 'witness', external: { name: 'X' } }] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.version_not_in_force' });
    const after = await signerStates(t.ctx, { versionId });
    expect(after.signers.map(signer => signer.state)).toEqual(['refused', 'superseded']);
    await expect(recordSignature(t.ctx, { signerId: school!.id, means: 'on_behalf', outcome: 'signed', signedDocument: { file: upload('s.pdf', 's') } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.acceptance.errors.version_superseded' });
  });
});

describe('the rows', () => {
  it('are refused by the database when changed', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await expectImmutable(t, acceptanceOnBehalf);
    await expectImmutable(t, documentSigner);
    await expectImmutable(t, acceptance);
  });
});

describe('the Processing Registry declaration', () => {
  it('exports the paper records made on a Person\'s behalf and erases them with the Person\'s Acceptances', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana } = await arrange(t);
    const refusedOne = await asked(t, ana.relationshipId, ana.personId, 'Ficha');
    await recordAcceptanceOnBehalf(t.ctx, { acceptanceId: refusedOne.request.id, outcome: 'refused', note: 'Recusou.' });
    const signedOne = await asked(t, ana.relationshipId, ana.personId, 'Termo');
    await recordAcceptanceOnBehalf(t.ctx, { acceptanceId: signedOne.request.id, outcome: 'signed', signedDocument: { file: upload('t.pdf', 't') } });
    const declaration = privacy.find(item => item.activity === 'documents.acceptance')!;
    const exportOf = defineQuery('test.onBehalfExport', async (ctx, input: { personId: Id }) => declaration.export(ctx, input.personId));
    expect(await exportOf(t.ctx, { personId: ana.personId })).toMatchObject({ onBehalf: expect.arrayContaining([expect.objectContaining({ outcome: 'refused' })]) });
    const dispose = defineCommand('test.onBehalfDispose', async (ctx, input: { personId: Id }) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, async () => {
        await declaration.erase(ctx, input.personId, { legalEntityId });
        await privacy.find(item => item.activity === 'documents.document')!.erase(ctx, input.personId, { legalEntityId });
      });
    });
    await dispose(t.ctx, { personId: ana.personId });
    expect(await t.db.select().from(acceptanceOnBehalf).where(eq(acceptanceOnBehalf.organizationId, t.organization.id))).toEqual([]);
    expect(await t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.organizationId, t.organization.id))).toEqual([]);
    expect(await t.db.select().from(document).where(eq(document.organizationId, t.organization.id))).toEqual([]);
  });
});

describe('the demo', () => {
  it('has a term signed on paper, a refused card, a ceremony and a certificate with its signers', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: CAPABILITIES });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: demo! }] });
    const paper = await t.db.select().from(acceptanceOnBehalf).where(eq(acceptanceOnBehalf.organizationId, t.organization.id));
    expect(new Set(paper.map(row => row.outcome))).toEqual(new Set(['signed', 'refused']));
    const bundled = await t.db.select().from(acceptance).where(eq(acceptance.organizationId, t.organization.id));
    expect(bundled.filter(row => row.bundleId !== null).length).toBeGreaterThanOrEqual(2);
    const signers = await t.db.select().from(documentSigner).where(eq(documentSigner.organizationId, t.organization.id));
    expect(signers.length).toBeGreaterThanOrEqual(2);
    const [states] = await factsOf(t.ctx, { versionIds: [signers[0]!.versionId] });
    expect(states!.signers.map(signer => signer.state)).toEqual(expect.arrayContaining(['signed', 'pending']));
  });
});

/** A certificate about the matrix's subject, with its worker as a signer. */
async function certificateAbout(t: TestContext, subject: Pick<AccessSubject, 'relationshipId'>) {
  await ensureDefaults(t.ctx);
  const stored = await storeDocument(t.ctx, { type: 'training_certificate', relationshipId: subject.relationshipId, dataClass: 'employment', file: upload('c.pdf', 'c') });
  await requireSigners(t.ctx, { versionId: stored.current!.id, signers: [{ role: 'worker', relationshipId: subject.relationshipId }] });
  return stored.current!.id;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/documents/versions/[versionId]/signers',
  route: signersRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Matrix Person', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    return { method: 'GET', params: { versionId: await certificateAbout(t, person) } };
  },
  population: {
    capability: 'huvela.documents.view',
    arrange: async (t, subject) => ({ request: { method: 'GET', params: { versionId: await certificateAbout(t, subject) } } }),
  },
});
