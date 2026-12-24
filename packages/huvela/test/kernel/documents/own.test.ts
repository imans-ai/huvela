/**
 * A person's own upload outside a request: a draft Document of the person, waiting for review,
 * refused for a user who is not linked to a Person or to a type the Organization does not offer.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classOfOwnUpload, getDocument, issueVersion, myDocuments, submitOwnDocument } from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const pdf = (text: string) => ({ name: 'file.pdf', content: Buffer.from(new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`)).toString('base64') });

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

async function arrange() {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-02') });
  const self = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
  return { t, ana, self };
}

describe('a person\'s own upload', () => {
  it('chooses the Data Class from the type', () => {
    expect(classOfOwnUpload('proof_of_address')).toBe('personal_identity');
    expect(classOfOwnUpload('training_certificate')).toBe('employment');
    expect(classOfOwnUpload('medical_certificate')).toBe('health_occupational');
  });

  it('is left as a draft for review and appears among the person\'s own Documents', async () => {
    const { t, ana, self } = await arrange();
    await linkFor(t, self, ana.personId);
    const stored = await expectAuditEvent(t, { action: 'documents.document.submitted_by_owner', subject: { kind: 'document' } }, () =>
      submitOwnDocument(self.ctx, { type: 'proof_of_address', file: pdf('address'), title: 'Conta de luz' }));
    expect(stored).toMatchObject({ type: 'proof_of_address', personId: ana.personId, state: 'draft', draft: { state: 'draft' } });
    expect(await myDocuments(self.ctx, {})).toMatchObject({ documents: [{ id: stored.id, draft: { state: 'draft' } }] });
    const document = await getDocument(t.ctx, { id: stored.id });
    await issueVersion(t.ctx, { documentId: document.id, versionId: stored.draft!.id }, { expectedVersion: document.version });
    expect(await myDocuments(self.ctx, {})).toMatchObject({ documents: [{ state: 'issued' }] });
  });

  it('is refused for a user not linked to a Person', async () => {
    const { self } = await arrange();
    await expect(submitOwnDocument(self.ctx, { type: 'proof_of_address', file: pdf('a') })).rejects.toMatchObject({ i18nKey: 'huvela.documents.errors.not_linked' });
  });

  it('is refused for a type the Organization does not offer', async () => {
    const { t, ana, self } = await arrange();
    await linkFor(t, self, ana.personId);
    await expect(submitOwnDocument(self.ctx, { type: 'no_such_type', file: pdf('a') })).rejects.toMatchObject({ code: 'not_found' });
  });
});
