/**
 * The documents module through its entry point with the harness storage fake: storing, new
 * versions, issuing, superseding and rejecting (typed errors, audit events, a version conflict),
 * the hash recorded and chained, issued versions refused by the database, read links (access check
 * by the Document's class, one access-log entry at issuance), requests with a calendar due date and
 * a Notification, "my documents", expiry at read time, the privacy handlers, the demo seed, the
 * routes and their access cases.
 */
import { createHash } from 'node:crypto';
import { and, eq, getTableName, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import { accessLog, auditEvent, evidenceChainEntry } from '../../../server/kernel/audit/schema';
import { underDisposal } from '../../../server/kernel/audit';
import {
  type DocumentView, cancelRequest, documentsOf, expiringDocuments, fulfilRequest, getDocument, issueVersion, myDocuments, readLink, rejectVersion,
  requestDocument, requestStatus, requestsOf, storeDocument, storeVersion,
} from '../../../server/kernel/documents';
import { demo } from '../../../server/kernel/documents/demo';
import { privacy } from '../../../server/kernel/documents/privacy';
import {
  acceptance, acceptanceRequest, document, documentGeneration, documentPolicy, documentPolicyMember, documentRequest, documentTemplate,
  documentTemplateVersion, documentVersion,
} from '../../../server/kernel/documents/schema';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import storeRoute from '../../../server/api/huvela/ui/documents/index.post';
import listRoute from '../../../server/api/huvela/ui/documents/index.get';
import mineRoute from '../../../server/api/huvela/ui/documents/mine.get';
import getRoute from '../../../server/api/huvela/ui/documents/[documentId].get';
import versionRoute from '../../../server/api/huvela/ui/documents/[documentId]/versions.post';
import linkRoute from '../../../server/api/huvela/ui/documents/versions/[versionId]/link.post';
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
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const upload = (name: string, text: string) => ({ name, content: Buffer.from(pdf(text)).toString('base64') });
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A statement the immutability trigger refuses (drizzle wraps the database error). */
async function expectRefused(statement: PromiseLike<unknown>): Promise<void> {
  const error = await Promise.resolve(statement).then(() => null, (failure: unknown) => failure);
  expect(String((error as { cause?: unknown } | null)?.cause ?? error)).toMatch(/immutable/);
}

/** An Organization with the document types, a Legal Entity, Ana in it, and the test user holding a Grant to manage Documents. */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  return { legalEntityId: legalEntityId!, ana };
}

const contractOf = (t: TestContext, relationshipId: Id, options: { issue?: boolean; expiresOn?: LocalDate | null } = {}) => storeDocument(t.ctx, {
  type: 'employment_contract',
  relationshipId,
  dataClass: 'employment',
  title: 'Employment contract',
  file: upload('contract.pdf', 'contract v1'),
  ...options,
});

describe('storing a Document', () => {
  it('stores and issues the first version, keeps the file privately and chains its hash', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, legalEntityId } = await arrange(t);
    const stored = await expectAuditEvent(t, {
      action: 'documents.document.stored',
      subject: { kind: 'document' },
      changed: [{ field: 'document.type_code', to: 'employment_contract' }, { field: 'document.data_class', to: 'employment' }],
    }, () => contractOf(t, ana.relationshipId));
    expect(stored).toMatchObject({
      type: 'employment_contract',
      personId: ana.personId,
      relationshipId: ana.relationshipId,
      legalEntityId,
      state: 'issued',
      retentionRule: 'labour.records',
      expiry: 'none',
      draft: null,
      current: { number: 1, state: 'issued', origin: 'upload', mediaType: 'application/pdf', fileName: 'contract.pdf', sha256: sha256(pdf('contract v1')) },
    });
    expect(JSON.stringify(stored)).not.toContain('storage');
    expect(t.storage.keys()).toEqual([expect.stringMatching(new RegExp(`^huvela/.+/${stored.id}/${stored.current!.id}$`))]);
    const chained = await t.db.select().from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.source, 'documents.version'), eq(evidenceChainEntry.sourceId, stored.current!.id)));
    expect(chained).toEqual([expect.objectContaining({ contentHash: sha256(pdf('contract v1')) })]);
  });

  it('reads the type from the content and names the download after it', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const stored = await storeDocument(t.ctx, {
      type: 'proof_of_address',
      relationshipId: ana.relationshipId,
      dataClass: 'personal_identity',
      file: { name: 'proof.html', content: Buffer.from(pdf('address')).toString('base64') },
    });
    expect(stored.current).toMatchObject({ mediaType: 'application/pdf', fileName: 'proof.pdf' });
  });

  it('gives typed errors and stores nothing for them', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, legalEntityId } = await arrange(t);
    const base = { type: 'employment_contract', relationshipId: ana.relationshipId, dataClass: 'employment' as const, file: upload('a.pdf', 'a') };
    const html = { name: 'page.pdf', content: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') };
    await expect(storeDocument(t.ctx, { ...base, file: html })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.documents.errors.file_unsupported_type' });
    await expect(storeDocument(t.ctx, { ...base, file: { name: 'empty.pdf', content: '' } })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.file_empty' });
    await expect(storeDocument(t.ctx, { ...base, file: { name: 'big.pdf', content: 'A'.repeat(7_000_000) } })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.file_too_large' });
    await expect(storeDocument(t.ctx, { ...base, file: { name: 'bad.pdf', content: 'not base64!' } })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.file_not_base64' });
    await expect(storeDocument(t.ctx, { ...base, type: 'no_such_type' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(storeDocument(t.ctx, { ...base, relationshipId: undefined })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.legal_entity_required' });
    await expect(storeDocument(t.ctx, { ...base, personId: '0190a0b0-0000-7000-8000-000000000001' as Id })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.relationship_of_another_person' });
    await expect(storeDocument(t.ctx, { ...base, relationshipId: undefined, legalEntityId, subject: { kind: 'no_such_kind', id: ana.personId } })).rejects.toThrow();
    expect(t.storage.keys()).toEqual([]);
  });

  it('needs a Grant to manage Documents of the class', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const clerk = await t.asUser({ id: 'clerk' }, { permissions: 'all' });
    await grantFor(t, clerk, { capabilities: CAPABILITIES, dataClasses: ['directory', 'employment'] });
    await expect(storeDocument(clerk.ctx, { type: 'medical_certificate', relationshipId: ana.relationshipId, dataClass: 'health_occupational', file: upload('aso.pdf', 'aso') }))
      .rejects.toMatchObject({ code: 'no_access' });
    const stranger = await t.asUser({ id: 'stranger' }, { permissions: ['huvela.documents.manage'] });
    await expect(contractOf(stranger, ana.relationshipId)).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('versions', () => {
  it('supersedes the issued version only with a reason, and refuses a stale version', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const stored = await contractOf(t, ana.relationshipId);
    await expect(storeVersion(t.ctx, { documentId: stored.id, file: upload('v2.pdf', 'v2') }, { expectedVersion: stored.version }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.documents.errors.reason_required' });
    const second = await expectAuditEvent(t, {
      action: 'documents.version.superseded',
      subject: { kind: 'document', id: stored.id },
      reason: 'Corrected the start date',
    }, () => storeVersion(t.ctx, { documentId: stored.id, file: upload('v2.pdf', 'v2'), reason: 'Corrected the start date', expiresOn: day('2027-01-31') }, { expectedVersion: stored.version }));
    expect(second).toMatchObject({ current: { number: 2, supersedesId: stored.current!.id, reason: 'Corrected the start date' }, expiresOn: '2027-01-31' });
    await expect(storeVersion(t.ctx, { documentId: stored.id, file: upload('v3.pdf', 'v3'), reason: 'Again' }, { expectedVersion: stored.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const detail = await getDocument(t.ctx, { id: stored.id });
    expect(detail.versions.map(version => [version.number, version.state])).toEqual([[2, 'issued'], [1, 'issued']]);
    expect(detail.personName).toBe('Ana Teste');
  });

  it('issues a draft once, and takes no other version while it waits', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const draft = await contractOf(t, ana.relationshipId, { issue: false });
    expect(draft).toMatchObject({ state: 'draft', current: null, draft: { number: 1, state: 'draft' } });
    expect(await t.db.select().from(evidenceChainEntry).where(and(eq(evidenceChainEntry.organizationId, t.ctx.organization.id), eq(evidenceChainEntry.source, 'documents.version')))).toEqual([]);
    await expect(storeVersion(t.ctx, { documentId: draft.id, file: upload('v2.pdf', 'v2') }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.documents.errors.draft_pending' });
    const issued = await expectAuditEvent(t, {
      action: 'documents.version.issued',
      changed: [{ field: 'document_version.state', from: 'draft', to: 'issued' }],
    }, () => issueVersion(t.ctx, { documentId: draft.id, versionId: draft.draft!.id }, { expectedVersion: draft.version }));
    expect(issued).toMatchObject({ state: 'issued', current: { id: draft.draft!.id, state: 'issued' }, draft: null });
    await expect(issueVersion(t.ctx, { documentId: draft.id, versionId: draft.draft!.id }, { expectedVersion: issued.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.version_not_draft' });
  });

  it('refuses in the database any change to an issued version, but not to a draft', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    await expectImmutable(t, documentVersion);
    const issued = await contractOf(t, ana.relationshipId);
    await expectRefused(t.db.update(documentVersion).set({ fileName: 'changed.pdf' }).where(eq(documentVersion.id, issued.current!.id)));
    await expectRefused(t.db.delete(documentVersion).where(eq(documentVersion.id, issued.current!.id)));
    const draft = await contractOf(t, ana.relationshipId, { issue: false });
    await t.db.update(documentVersion).set({ fileName: 'renamed.pdf' }).where(eq(documentVersion.id, draft.draft!.id));
  });
});

describe('read links', () => {
  /** Ana's occupational health certificate (a sensitive class) and her contract. */
  async function arrangeTwo(t: TestContext) {
    const { ana, legalEntityId } = await arrange(t);
    const aso = await storeDocument(t.ctx, { type: 'medical_certificate', relationshipId: ana.relationshipId, dataClass: 'health_occupational', file: upload('aso.pdf', 'aso') });
    const contract = await contractOf(t, ana.relationshipId);
    return { ana, legalEntityId, aso, contract };
  }

  const linkLog = (t: TestContext) => t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.ctx.organization.id), eq(accessLog.entryPoint, 'documents.readLink')));

  it('issues a short-lived attachment link and logs that issuance once', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { aso } = await arrangeTwo(t);
    const viewer = await t.asUser({ id: 'nurse' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: ['huvela.documents.view'], dataClasses: ['health_occupational'] });
    const link = await readLink(viewer.ctx, { versionId: aso.current!.id });
    expect(link).toMatchObject({ disposition: 'attachment', url: expect.stringContaining('download=aso.pdf') });
    expect(link.url).toContain('ttl=120');
    expect(await linkLog(t)).toEqual([expect.objectContaining({ access: 'download', dataClass: 'health_occupational', actorId: 'nurse' })]);
  });

  it('refuses a link for a class the reader lacks, as if the version did not exist', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { aso, contract } = await arrangeTwo(t);
    const viewer = await t.asUser({ id: 'clerk' }, { permissions: 'all' });
    await grantFor(t, viewer, { capabilities: ['huvela.documents.view'], dataClasses: ['directory', 'employment'] });
    await expect(readLink(viewer.ctx, { versionId: aso.current!.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(viewer.ctx, { versionId: contract.current!.id })).resolves.toMatchObject({ disposition: 'attachment' });
    expect((await documentsOf(viewer.ctx, { personId: aso.personId })).map(item => item.type)).toEqual(['employment_contract']);
    expect(await linkLog(t)).toEqual([]);
  });

  it('shows only images inline', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]);
    const photo = await storeDocument(t.ctx, { type: 'other', relationshipId: ana.relationshipId, dataClass: 'employment', file: { name: 'badge.png', bytes: png } });
    const contract = await contractOf(t, ana.relationshipId);
    expect(await readLink(t.ctx, { versionId: photo.current!.id, inline: true })).toMatchObject({ disposition: 'inline' });
    expect(await readLink(t.ctx, { versionId: contract.current!.id, inline: true })).toMatchObject({ disposition: 'attachment' });
  });
});

describe('requests', () => {
  it('asks a Person by a due date from the calendar, tells them, and is fulfilled after review', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const self = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, self, ana.personId);

    const request = await expectAuditEvent(t, { action: 'documents.request.created', subject: { kind: 'document_request' } }, () => requestDocument(t.ctx, {
      type: 'proof_of_address',
      relationshipId: ana.relationshipId,
      dataClass: 'personal_identity',
      due: { kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after' },
      anchor: day('2026-11-14'),
    }));
    expect(request).toMatchObject({ state: 'open', dueOn: '2026-11-24', overdue: false, personId: ana.personId });
    expect((await myNotifications(self.ctx, {})).items).toEqual([expect.objectContaining({ type: 'documents.requested' })]);

    const submitted = await expectAuditEvent(t, { action: 'documents.request.submitted' }, () =>
      fulfilRequest(self.ctx, { requestId: request.id, file: upload('address.pdf', 'address') }, { expectedVersion: request.version }));
    expect(submitted).toMatchObject({ state: 'submitted', documentId: expect.any(String), versionId: expect.any(String) });
    const mine = await myDocuments(self.ctx, {});
    expect(mine).toMatchObject({ linked: true, requests: [{ id: request.id, state: 'submitted' }], documents: [{ id: submitted.documentId, state: 'draft', draft: { state: 'draft' } }] });

    const rejected = await rejectVersion(t.ctx, { documentId: submitted.documentId!, versionId: submitted.versionId!, reason: 'The page is cut off' }, { expectedVersion: 1 });
    expect(rejected.draft).toBeNull();
    expect(await requestStatus(t.ctx, { requestId: request.id })).toMatchObject({ state: 'open' });

    const again = await fulfilRequest(self.ctx, { requestId: request.id, file: upload('address-2.pdf', 'address 2') }, { expectedVersion: submitted.version + 1 });
    expect(again).toMatchObject({ state: 'submitted', documentId: submitted.documentId });
    const document = await getDocument(t.ctx, { id: submitted.documentId! });
    expect(document.versions.map(version => [version.number, version.state])).toEqual([[2, 'draft'], [1, 'rejected']]);
    await issueVersion(t.ctx, { documentId: document.id, versionId: again.versionId! }, { expectedVersion: document.version });
    expect(await requestStatus(t.ctx, { requestId: request.id })).toMatchObject({ state: 'fulfilled', versionId: again.versionId });
    expect((await requestsOf(t.ctx, { personId: ana.personId })).map(item => item.state)).toEqual(['fulfilled']);
    expect(await myDocuments(self.ctx, {})).toMatchObject({ requests: [], documents: [{ state: 'issued' }] });
  });

  it('is fulfilled at once by an HR user, refused to anyone else, and cancelled only while open', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const due = { kind: 'relative' as const, amount: 5, unit: 'calendar_days' as const, direction: 'after' as const };
    const request = await requestDocument(t.ctx, { type: 'education_certificate', relationshipId: ana.relationshipId, dataClass: 'personal_identity', due, anchor: day('2026-11-01') });
    expect(request.overdue).toBe(true);
    const other = await t.asUser({ id: 'other' }, { permissions: ['huvela.self.use'] });
    await expect(fulfilRequest(other.ctx, { requestId: request.id, file: upload('x.pdf', 'x') })).rejects.toMatchObject({ code: 'no_permission' });
    const fulfilled = await expectAuditEvent(t, { action: 'documents.request.fulfilled' }, () => fulfilRequest(t.ctx, { requestId: request.id, file: upload('diploma.pdf', 'diploma') }));
    expect(fulfilled).toMatchObject({ state: 'fulfilled', overdue: false });
    await expect(cancelRequest(t.ctx, { requestId: request.id })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.request_closed' });
    const second = await requestDocument(t.ctx, { type: 'education_certificate', relationshipId: ana.relationshipId, dataClass: 'personal_identity', due });
    await expect(cancelRequest(t.ctx, { requestId: second.id }, { expectedVersion: 9 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await expectAuditEvent(t, { action: 'documents.request.cancelled', reason: 'Received on paper' }, () =>
      cancelRequest(t.ctx, { requestId: second.id, reason: 'Received on paper' }, { expectedVersion: second.version }))).toMatchObject({ state: 'cancelled' });
  });

  it('needs a Person', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    await expect(requestDocument(t.ctx, { type: 'other', legalEntityId, dataClass: 'employment', due: { kind: 'relative', amount: 1, unit: 'calendar_days', direction: 'after' } }))
      .rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.person_required' });
  });
});

describe('reading', () => {
  it('computes expiry at read time and lists what expires soon', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const expired = await contractOf(t, ana.relationshipId, { expiresOn: day('2026-10-01') });
    const soon = await contractOf(t, ana.relationshipId, { expiresOn: day('2026-12-01') });
    await contractOf(t, ana.relationshipId, { expiresOn: day('2027-12-01') });
    const all = await documentsOf(t.ctx, { personId: ana.personId });
    expect(Object.fromEntries(all.map((item: DocumentView) => [item.id, item.expiry]))).toMatchObject({ [expired.id]: 'expired', [soon.id]: 'expiring' });
    expect((await expiringDocuments(t.ctx, {})).map(item => item.id)).toEqual([expired.id, soon.id]);
    await expect(documentsOf(t.ctx, {})).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.subject_required' });
  });

  it('gives an unlinked viewer an empty "my documents"', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    expect(await myDocuments(t.ctx, {})).toEqual({ linked: false, requests: [], documents: [], sent: [] });
  });
});

describe('the Processing Registry declaration', () => {
  it('exports a Person\'s Documents without storage keys, and erases them with their files under the Legal Entity disposed of', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, legalEntityId } = await arrange(t);
    const stored = await contractOf(t, ana.relationshipId);
    const [declaration] = privacy;
    const exportOf = defineQuery('test.documentsExport', async (ctx, input: { personId: Id }) => declaration.export(ctx, input.personId));
    const exported = await exportOf(t.ctx, { personId: ana.personId }) as { documents: { id: Id }[] };
    expect(exported.documents.map(item => item.id)).toEqual([stored.id]);
    expect(JSON.stringify(exported)).not.toContain('huvela/');

    const dispose = defineCommand('test.documentsDispose', async (ctx, input: { personId: Id }) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, () => declaration.erase(ctx, input.personId, { legalEntityId }));
    });
    await dispose(t.ctx, { personId: ana.personId });
    expect(await t.db.select().from(document).where(eq(document.organizationId, t.ctx.organization.id))).toEqual([]);
    expect(await t.db.select().from(documentVersion).where(eq(documentVersion.organizationId, t.ctx.organization.id))).toEqual([]);
    expect(t.storage.keys()).toEqual([]);
  });
});

describe('the demo', () => {
  it('gives several cast members Documents: one expired, one with two versions, one open request', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: CAPABILITIES });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: demo! }] });
    const rows = await t.db.select().from(document).where(eq(document.organizationId, t.ctx.organization.id));
    expect(new Set(rows.map(row => row.personId)).size).toBeGreaterThanOrEqual(3);
    const views = await Promise.all(rows.map(row => getDocument(t.ctx, { id: row.id })));
    expect(views.some(view => view.expiry === 'expired')).toBe(true);
    expect(views.some(view => view.versions.length === 2 && view.current?.number === 2)).toBe(true);
    const employee = rows.find(row => row.typeCode === 'proof_of_address')!;
    expect((await requestsOf(t.ctx, { personId: employee.personId! })).map(item => item.state)).toEqual(['open']);
    // One stored file per version (the contract and the systems policy have two each).
    const versions = await t.db.select({ id: documentVersion.id }).from(documentVersion).where(eq(documentVersion.organizationId, t.ctx.organization.id));
    expect(versions.length).toBeGreaterThan(rows.length);
    expect(t.storage.keys().length).toBe(versions.length);
  });

  it('records the audit events of the commands it stands for, naming every table it writes and every Acceptance', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: demo! }] });
    const events = await t.db.select().from(auditEvent).where(eq(auditEvent.organizationId, t.organization.id));
    const named = new Set(events.flatMap(event => [event.subjectId, ...event.changes.map(change => change.id)]));
    const tables = [document, documentVersion, documentRequest, documentTemplate, documentTemplateVersion, documentGeneration, documentPolicy, documentPolicyMember, acceptanceRequest, acceptance];
    const uncovered: string[] = [];
    for (const table of tables) {
      const result = await t.db.execute(sql`select id from ${sql.identifier('huvela')}.${sql.identifier(getTableName(table))} where organization_id = ${t.organization.id}`);
      const ids = (result as unknown as { rows: { id: string }[] }).rows.map(row => row.id);
      expect(ids.length, getTableName(table)).toBeGreaterThan(0);
      if (!ids.some(id => named.has(id))) uncovered.push(getTableName(table));
    }
    expect(uncovered).toEqual([]);
    const accepted = await t.db.select({ id: acceptance.id }).from(acceptance).where(eq(acceptance.organizationId, t.organization.id));
    expect(accepted.filter(row => !named.has(row.id))).toEqual([]);
    const actions = new Set(events.map(event => event.action));
    for (const action of ['documents.document.stored', 'documents.document.submitted_by_owner', 'documents.version.superseded', 'documents.request.created', 'documents.policy.created', 'documents.template.created', 'documents.document.generated', 'documents.acceptance.requested', 'documents.acceptance.recorded']) {
      expect(actions, action).toContain(action);
    }
  });
});

describe('routes', () => {
  it('stores, adds a version, reads and links through the screens API', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana } = await arrange(t);
    const created = await t.request(storeRoute, {
      method: 'POST',
      body: { type: 'employment_contract', relationshipId: ana.relationshipId, dataClass: 'employment', file: upload('c.pdf', 'c') },
    });
    expect(created).toMatchObject({ status: 201, body: { state: 'issued', version: 2 } });
    const id = (created.body as DocumentView).id;
    expect(await t.request(versionRoute, { method: 'POST', params: { documentId: id }, body: { file: upload('c2.pdf', 'c2'), reason: 'Signed copy' }, headers: { 'if-match': '"1"' } }))
      .toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const second = await t.request(versionRoute, { method: 'POST', params: { documentId: id }, body: { file: upload('c2.pdf', 'c2'), reason: 'Signed copy' }, headers: { 'if-match': '"2"' } });
    expect(second).toMatchObject({ status: 201, body: { current: { number: 2 } } });
    expect(await t.request(listRoute, { method: 'GET', query: { personId: ana.personId } })).toMatchObject({ status: 200, body: [{ id }] });
    expect(await t.request(getRoute, { method: 'GET', params: { documentId: id } })).toMatchObject({ status: 200, body: { id, versions: [{ number: 2 }, { number: 1 }] } });
    const versionId = (second.body as DocumentView).current!.id;
    expect(await t.request(linkRoute, { method: 'POST', params: { versionId }, body: {} })).toMatchObject({ status: 200, body: { disposition: 'attachment' } });
    expect(await t.request(mineRoute, { method: 'GET' })).toMatchObject({ status: 200, body: { linked: false } });
    expect((await auditEventsOf(t)).map(event => event.action)).toEqual(expect.arrayContaining(['documents.document.stored', 'documents.version.superseded']));
  });
});

/** A Document about the matrix's subject, of a class. */
async function documentAbout(t: TestContext, subject: AccessSubject, dataClass: 'employment' | 'health_occupational' = 'employment') {
  await ensureDefaults(t.ctx);
  return storeDocument(t.ctx, { type: 'other', relationshipId: subject.relationshipId, dataClass, title: 'Matrix document', file: upload('m.pdf', 'm') });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/documents/[documentId]',
  route: getRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: CAPABILITIES });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const stored = await storeDocument(t.ctx, { type: 'other', legalEntityId: legalEntityId!, dataClass: 'employment', file: upload('o.pdf', 'o') });
    return { method: 'GET', params: { documentId: stored.id } };
  },
  population: {
    capability: 'huvela.documents.view',
    arrange: async (t, subject) => ({ request: { method: 'GET', params: { documentId: (await documentAbout(t, subject)).id } } }),
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/documents/versions/[versionId]/link',
  route: linkRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: CAPABILITIES });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const stored = await storeDocument(t.ctx, { type: 'other', legalEntityId: legalEntityId!, dataClass: 'employment', file: upload('o.pdf', 'o') });
    return { method: 'POST', params: { versionId: stored.current!.id }, body: {} };
  },
  population: {
    capability: 'huvela.documents.view',
    arrange: async (t, subject) => {
      const stored = await documentAbout(t, subject);
      return { request: { method: 'POST', params: { versionId: stored.current!.id }, body: {} }, markers: [stored.current!.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/documents',
  route: listRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Listed Person', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    return { method: 'GET', query: { personId: person.personId } };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: {
    capability: 'huvela.documents.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const stored = await documentAbout(t, subject);
      return { request: { method: 'GET', query: { personId: subject.personId } }, markers: [stored.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.documents.view',
    classes: ['health_occupational'],
    fields: ['title'],
    arrange: async (t, subject) => {
      await documentAbout(t, subject, 'health_occupational');
      return { request: { method: 'GET', query: { personId: subject.personId } } };
    },
  },
});
