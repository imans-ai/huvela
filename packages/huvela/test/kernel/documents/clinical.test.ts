/**
 * Write-only uploads and the clinical review of an uploaded file (ADR 0152),
 * through the documents entry point: a write-only file is never served to whoever uploaded it, who
 * still sees that it was sent; a person's own occupational-health upload waits for a staff
 * confirmation before it is issued; the clinical flag raises a Document to `health_clinical` and
 * hides it from readers without that class; audit events, typed errors and a version conflict.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATA_CLASSES } from '../../../server/db/schema/columns';
import {
  confirmNonClinical, documentsOf, flagClinical, fulfilRequest, getDocument, issueVersion, myDocuments, readLink, rejectVersion, requestDocument,
  storeDocument, submitOwnDocument,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { privacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const CAPABILITIES = ['huvela.documents.view', 'huvela.documents.manage'];
const NON_CLINICAL = DATA_CLASSES.filter(dataClass => dataClass !== 'health_clinical');

const upload = (name: string, text: string) => ({ name, content: Buffer.from(new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`)).toString('base64') });

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/**
 * An Organization with Ana, linked to her own user; the test user, a clinician holding every class;
 * and a personnel clerk holding the documents capabilities over every class but `health_clinical`.
 */
async function arrange() {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: CAPABILITIES });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-02') });
  const self = await t.asUser({ id: 'ana' }, { permissions: 'all' });
  await linkFor(t, self, ana.personId);
  const clerk = await t.asUser({ id: 'clerk' }, { permissions: 'all' });
  await grantFor(t, clerk, { capabilities: CAPABILITIES, dataClasses: NON_CLINICAL });
  return { t, ana, self, clerk, legalEntityId: legalEntityId! };
}

const certificate = (self: TestContext, options: { writeOnly?: boolean } = {}) =>
  submitOwnDocument(self.ctx, { type: 'medical_certificate', file: upload('atestado.pdf', 'atestado'), title: 'Atestado médico', ...options });

describe('a write-only upload', () => {
  it('cannot be read back by the person who sent it, who sees that it was sent', async () => {
    const { t, self } = await arrange();
    const sent = await certificate(self, { writeOnly: true });
    expect(sent.draft).toMatchObject({ writeOnly: true, state: 'draft' });
    await expect(readLink(self.ctx, { versionId: sent.draft!.id })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.documents.errors.write_only' });
    const mine = await myDocuments(self.ctx, {});
    expect(mine.documents).toEqual([]);
    expect(mine.sent).toEqual([{ documentId: sent.id, versionId: sent.draft!.id, type: 'medical_certificate', sentAt: expect.any(String), state: 'draft' }]);
    expect(JSON.stringify(mine.sent)).not.toContain('atestado');
    // Staff who may read the class are served it.
    await expect(readLink(t.ctx, { versionId: sent.draft!.id })).resolves.toMatchObject({ disposition: 'attachment' });
  });

  it('is never served to a staff uploader either, while another reader is', async () => {
    const { t, ana, clerk } = await arrange();
    const stored = await storeDocument(clerk.ctx, {
      type: 'medical_certificate',
      relationshipId: ana.relationshipId,
      dataClass: 'health_occupational',
      file: upload('aso.pdf', 'aso'),
      writeOnly: true,
    });
    expect(stored.current).toMatchObject({ writeOnly: true, state: 'issued' });
    await expect(readLink(clerk.ctx, { versionId: stored.current!.id })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.write_only' });
    await expect(readLink(t.ctx, { versionId: stored.current!.id })).resolves.toMatchObject({ disposition: 'attachment' });
    // The uploader still sees the Document's facts.
    await expect(getDocument(clerk.ctx, { id: stored.id })).resolves.toMatchObject({ id: stored.id });
  });

  it('works for a request the person fulfils', async () => {
    const { t, ana, self } = await arrange();
    const request = await requestDocument(t.ctx, {
      type: 'medical_certificate',
      relationshipId: ana.relationshipId,
      dataClass: 'health_occupational',
      due: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after' },
    });
    const submitted = await fulfilRequest(self.ctx, { requestId: request.id, file: upload('atestado.pdf', 'atestado'), writeOnly: true }, { expectedVersion: request.version });
    await expect(readLink(self.ctx, { versionId: submitted.versionId! })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.write_only' });
    expect((await myDocuments(self.ctx, {})).sent).toMatchObject([{ documentId: submitted.documentId, state: 'draft' }]);
  });

  it('is off by default: the person reopens their own upload', async () => {
    const { self } = await arrange();
    const sent = await certificate(self);
    expect(sent.draft).toMatchObject({ writeOnly: false });
    await expect(readLink(self.ctx, { versionId: sent.draft!.id })).resolves.toMatchObject({ disposition: 'attachment' });
    expect(await myDocuments(self.ctx, {})).toMatchObject({ documents: [{ id: sent.id }], sent: [] });
  });
});

describe('the clinical review of an uploaded certificate', () => {
  it('keeps a person\'s own occupational-health upload pending until staff confirm it has no clinical content', async () => {
    const { t, self } = await arrange();
    const sent = await certificate(self);
    expect(sent).toMatchObject({ dataClass: 'health_occupational', clinicalReview: 'pending' });
    const pending = await getDocument(t.ctx, { id: sent.id });
    await expect(issueVersion(t.ctx, { documentId: sent.id, versionId: sent.draft!.id }, { expectedVersion: pending.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.documents.errors.clinical_review_pending' });

    const confirmed = await expectAuditEvent(t, {
      action: 'documents.document.confirmed_non_clinical',
      subject: { kind: 'document', id: sent.id },
      changed: [{ field: 'document.clinical_review', from: 'pending', to: 'confirmed' }],
    }, () => confirmNonClinical(t.ctx, { documentId: sent.id }, { expectedVersion: pending.version }));
    expect(confirmed).toEqual({ documentId: sent.id, dataClass: 'health_occupational', clinicalReview: 'confirmed', version: pending.version + 1 });
    const issued = await issueVersion(t.ctx, { documentId: sent.id, versionId: sent.draft!.id }, { expectedVersion: confirmed.version });
    expect(issued).toMatchObject({ state: 'issued', clinicalReview: 'confirmed' });
    await expect(confirmNonClinical(t.ctx, { documentId: sent.id }, { expectedVersion: issued.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.clinical_review_not_pending' });
  });

  it('needs no review for other classes, nor for a file staff store themselves', async () => {
    const { t, ana, self } = await arrange();
    const address = await submitOwnDocument(self.ctx, { type: 'proof_of_address', file: upload('conta.pdf', 'conta') });
    expect(address.clinicalReview).toBeNull();
    const aso = await storeDocument(t.ctx, { type: 'medical_certificate', relationshipId: ana.relationshipId, dataClass: 'health_occupational', file: upload('aso.pdf', 'aso') });
    expect(aso).toMatchObject({ state: 'issued', clinicalReview: null });
  });

  it('ends with a rejected draft, and starts again with the next upload', async () => {
    const { t, ana, self } = await arrange();
    const request = await requestDocument(t.ctx, {
      type: 'medical_certificate',
      relationshipId: ana.relationshipId,
      dataClass: 'health_occupational',
      due: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after' },
    });
    const first = await fulfilRequest(self.ctx, { requestId: request.id, file: upload('a.pdf', 'first') }, { expectedVersion: request.version });
    const pending = await getDocument(t.ctx, { id: first.documentId! });
    expect(pending.clinicalReview).toBe('pending');
    const rejected = await rejectVersion(t.ctx, { documentId: pending.id, versionId: first.versionId!, reason: 'Ilegível' }, { expectedVersion: pending.version });
    expect(rejected.clinicalReview).toBeNull();
    await fulfilRequest(self.ctx, { requestId: request.id, file: upload('b.pdf', 'second') }, { expectedVersion: first.version + 1 });
    expect((await getDocument(t.ctx, { id: pending.id })).clinicalReview).toBe('pending');
  });

  it('refuses a stale version', async () => {
    const { t, self } = await arrange();
    const sent = await certificate(self);
    await expect(confirmNonClinical(t.ctx, { documentId: sent.id }, { expectedVersion: sent.version + 5 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(flagClinical(t.ctx, { documentId: sent.id }, { expectedVersion: sent.version + 5 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('the clinical flag', () => {
  it('raises the file to health_clinical and hides it from readers without that class', async () => {
    const { t, ana, self, clerk } = await arrange();
    const sent = await certificate(self);
    const before = await getDocument(clerk.ctx, { id: sent.id });
    expect(before.dataClass).toBe('health_occupational');

    const flagged = await expectAuditEvent(t, {
      action: 'documents.document.flagged_clinical',
      subject: { kind: 'document', id: sent.id },
      changed: [{ field: 'document.data_class', from: 'health_occupational', to: 'health_clinical' }, { field: 'document.clinical_review', from: 'pending', to: 'flagged' }],
    }, () => flagClinical(clerk.ctx, { documentId: sent.id }, { expectedVersion: before.version }));
    expect(flagged).toEqual({ documentId: sent.id, dataClass: 'health_clinical', clinicalReview: 'flagged', version: before.version + 1 });

    // The clerk who flagged it no longer sees it.
    await expect(getDocument(clerk.ctx, { id: sent.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(clerk.ctx, { versionId: sent.draft!.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await documentsOf(clerk.ctx, { personId: ana.personId })).toEqual([]);

    // A holder of the clinical class reads it and may issue the draft.
    const clinical = await getDocument(t.ctx, { id: sent.id });
    expect(clinical).toMatchObject({ dataClass: 'health_clinical', clinicalReview: 'flagged' });
    await expect(readLink(t.ctx, { versionId: sent.draft!.id })).resolves.toMatchObject({ disposition: 'attachment' });
    await expect(issueVersion(t.ctx, { documentId: sent.id, versionId: sent.draft!.id }, { expectedVersion: clinical.version })).resolves.toMatchObject({ state: 'issued' });

    // The person still reads their own clinical file (the self rule reaches own health_clinical).
    expect(await myDocuments(self.ctx, {})).toMatchObject({ documents: [{ id: sent.id, dataClass: 'health_clinical' }] });
  });

  it('applies to an issued file staff stored, and moves the request with it', async () => {
    const { t, ana, clerk } = await arrange();
    const request = await requestDocument(t.ctx, {
      type: 'medical_certificate',
      relationshipId: ana.relationshipId,
      dataClass: 'health_occupational',
      due: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after' },
    });
    const fulfilled = await fulfilRequest(clerk.ctx, { requestId: request.id, file: upload('aso.pdf', 'aso') }, { expectedVersion: request.version });
    expect(fulfilled.state).toBe('fulfilled');
    const issued = await getDocument(clerk.ctx, { id: fulfilled.documentId! });
    expect(issued.clinicalReview).toBeNull();
    await flagClinical(clerk.ctx, { documentId: issued.id }, { expectedVersion: issued.version });
    expect(await documentsOf(clerk.ctx, { personId: ana.personId })).toEqual([]);
    const flagged = await getDocument(t.ctx, { id: issued.id });
    expect(flagged).toMatchObject({ state: 'issued', dataClass: 'health_clinical', clinicalReview: 'flagged' });
    await expect(flagClinical(t.ctx, { documentId: issued.id }, { expectedVersion: flagged.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.documents.errors.already_clinical' });
  });

  it('keeps a write-only upload among what its sender sent', async () => {
    const { t, self } = await arrange();
    const sent = await certificate(self, { writeOnly: true });
    await flagClinical(t.ctx, { documentId: sent.id }, { expectedVersion: sent.version });
    expect((await myDocuments(self.ctx, {})).sent).toMatchObject([{ documentId: sent.id, type: 'medical_certificate', state: 'draft' }]);
    await expect(readLink(self.ctx, { versionId: sent.draft!.id })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.write_only' });
  });

  it('is refused to someone who may not manage the Document', async () => {
    const { t, self } = await arrange();
    const sent = await certificate(self);
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.documents.manage'] });
    await expect(flagClinical(outsider.ctx, { documentId: sent.id }, { expectedVersion: sent.version })).rejects.toMatchObject({ code: 'no_access' });
    await expect(confirmNonClinical(self.ctx, { documentId: sent.id }, { expectedVersion: sent.version })).rejects.toMatchObject({ code: 'no_access' });
  });
});
