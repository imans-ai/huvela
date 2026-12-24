/**
 * Subject authorizers through the documents entry point: with an authorizer
 * registered for a subject kind, the owning module alone decides who reads, lists and gets a read
 * link of a Document attached to one of its records (one check per record of a listing, the read
 * logged under the owner's rule); kinds without one are read by the Document's class as before.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog } from '../../../server/kernel/audit/schema';
import {
  type SubjectAction, type SubjectAuthorizer, documentsOf, expiringDocuments, getDocument, myDocuments, readLink, registerSubjectAuthorizer, storeDocument,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { privacy } from '../../../server/kernel/documents/privacy';
import { type Id, defineSubjectKind, deterministicId, subjectKinds } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);

/** A record kind of a fictional module that decides who sees its records' attachments. */
const caseFile = subjectKinds.register(defineSubjectKind('fixture_case_file'), 'fixture');
/** A record kind with no authorizer: its attachments are read by their class. */
const plainRecord = subjectKinds.register(defineSubjectKind('fixture_plain_record'), 'fixture');

const firstCase = deterministicId('fixture', 'case-1');
const secondCase = deterministicId('fixture', 'case-2');

/** Who the fictional module lets into which case file, and every question it was asked. */
const members = new Map<Id, readonly string[]>([[firstCase, ['agent']], [secondCase, ['agent', 'lead']]]);
const asked: { subjectId: Id; action: SubjectAction; userId: string | null }[] = [];
const authorizer: SubjectAuthorizer = (ctx, { subjectId, action }) => {
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : null;
  asked.push({ subjectId, action, userId });
  return userId !== null && (members.get(subjectId) ?? []).includes(userId) ? 'allowed' : 'denied';
};

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
  cleanups.push(registerSubjectAuthorizer(caseFile, authorizer));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const upload = (name: string, text: string) => ({ name, content: Buffer.from(pdf(text)).toString('base64') });

/**
 * HR (the test user, with a Grant over every class) stores, for Ana: two health attachments of the
 * first case file, one of the second, one attached to a record without an authorizer, and her
 * contract.
 */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  const attach = (subject: { kind: string; id: Id }, text: string) => storeDocument(t.ctx, {
    type: 'medical_certificate',
    relationshipId: ana.relationshipId,
    subject,
    dataClass: 'health_occupational',
    expiresOn: day('2026-01-10'),
    file: upload(`${text}.pdf`, text),
  });
  const first = await attach({ kind: caseFile, id: firstCase }, 'first-a');
  const firstAgain = await attach({ kind: caseFile, id: firstCase }, 'first-b');
  const second = await attach({ kind: caseFile, id: secondCase }, 'second');
  const plain = await attach({ kind: plainRecord, id: firstCase }, 'plain');
  const contract = await storeDocument(t.ctx, { type: 'employment_contract', relationshipId: ana.relationshipId, dataClass: 'employment', file: upload('contract.pdf', 'contract') });
  asked.length = 0;
  return { ana, first, firstAgain, second, plain, contract };
}

const logOf = (t: TestContext, actorId: string) => t.db.select().from(accessLog)
  .where(and(eq(accessLog.organizationId, t.ctx.organization.id), eq(accessLog.actorId, actorId)));

describe('a subject kind with an authorizer', () => {
  it('lets a reader the owning module allows read, list and link its attachments without a documents Grant', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { first, firstAgain, second } = await arrange(t);
    const agent = await t.asUser({ id: 'agent' }, { permissions: [] });

    expect(await getDocument(agent.ctx, { id: first.id })).toMatchObject({ id: first.id, subject: { kind: caseFile, id: firstCase } });
    const listed = await documentsOf(agent.ctx, { subject: { kind: caseFile, id: firstCase } });
    expect(listed.map(item => item.id).sort()).toEqual([first.id, firstAgain.id].sort());
    expect(await readLink(agent.ctx, { versionId: second.current!.id })).toMatchObject({ disposition: 'attachment' });

    expect(asked.map(({ action }) => action)).toEqual(['read', 'list', 'download']);
    const log = await logOf(t, 'agent');
    expect(log).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'fixture.subject_authorizer', grantId: null, access: 'read', dataClass: 'health_occupational', entryPoint: 'documents.get' }),
      expect.objectContaining({ rule: 'fixture.subject_authorizer', access: 'download', entryPoint: 'documents.readLink' }),
    ]));
  });

  it('hides its attachments from a reader the owning module denies, even one with a Grant over their class', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, first, second, plain, contract } = await arrange(t);
    const nurse = await t.asUser({ id: 'nurse' }, { permissions: 'all' });
    await grantFor(t, nurse, { capabilities: ['huvela.documents.view'], dataClasses: ['employment', 'health_occupational'] });

    await expect(getDocument(nurse.ctx, { id: first.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(nurse.ctx, { versionId: second.current!.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await documentsOf(nurse.ctx, { subject: { kind: caseFile, id: firstCase } })).toEqual([]);
    const ofAna = await documentsOf(nurse.ctx, { personId: ana.personId });
    expect(ofAna.map(item => item.id).sort()).toEqual([plain.id, contract.id].sort());
    expect((await expiringDocuments(nurse.ctx, { withinDays: 3650 })).map(item => item.id)).toEqual([plain.id]);
    expect((await logOf(t, 'nurse')).filter(row => row.rule === 'fixture.subject_authorizer')).toEqual([]);
  });

  it('asks once per record of a listing, and keeps what each record allows', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, second, plain, contract } = await arrange(t);
    const lead = await t.asUser({ id: 'lead' }, { permissions: 'all' });
    await grantFor(t, lead, { capabilities: ['huvela.documents.view'], dataClasses: ['employment', 'health_occupational'] });

    const listed = await documentsOf(lead.ctx, { personId: ana.personId });
    expect(listed.map(item => item.id).sort()).toEqual([second.id, plain.id, contract.id].sort());
    expect(asked.map(({ subjectId }) => subjectId).sort()).toEqual([firstCase, secondCase].sort());
    expect(asked.every(({ action }) => action === 'list')).toBe(true);
  });

  it('shows the Person it is about only what the owning module allows them', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { ana, first, contract } = await arrange(t);
    const self = await t.asUser({ id: 'ana' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, self, ana.personId);

    const mine = (await myDocuments(self.ctx, {})).documents.map(item => item.id);
    expect(mine).toContain(contract.id);
    expect(mine).not.toContain(first.id);
    await expect(getDocument(self.ctx, { id: first.id })).rejects.toMatchObject({ code: 'not_found' });

    members.set(firstCase, ['agent', 'ana']);
    try {
      expect((await myDocuments(self.ctx, {})).documents.map(item => item.id)).toContain(first.id);
      expect(await getDocument(self.ctx, { id: first.id })).toMatchObject({ id: first.id });
    }
    finally {
      members.set(firstCase, ['agent']);
    }
  });
});

describe('a subject kind without an authorizer', () => {
  it('is read by the Document class as before', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { plain } = await arrange(t);
    const agent = await t.asUser({ id: 'agent' }, { permissions: ['huvela.self.use'] });
    const clerk = await t.asUser({ id: 'clerk' }, { permissions: 'all' });
    await grantFor(t, clerk, { capabilities: ['huvela.documents.view'], dataClasses: ['employment'] });
    const nurse = await t.asUser({ id: 'nurse' }, { permissions: 'all' });
    await grantFor(t, nurse, { capabilities: ['huvela.documents.view'], dataClasses: ['health_occupational'] });

    await expect(getDocument(agent.ctx, { id: plain.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(clerk.ctx, { versionId: plain.current!.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await getDocument(nurse.ctx, { id: plain.id })).toMatchObject({ id: plain.id });
    expect(await documentsOf(nurse.ctx, { subject: { kind: plainRecord, id: firstCase } })).toEqual([expect.objectContaining({ id: plain.id })]);
    expect(asked).toEqual([]);
  });
});

describe('registering', () => {
  it('refuses a second authorizer for a kind, and undoes its own registration', () => {
    expect(() => registerSubjectAuthorizer(caseFile, () => 'allowed')).toThrow(/already has a subject authorizer/);
    const kind = defineSubjectKind('fixture_other_file');
    const undo = registerSubjectAuthorizer(kind, () => 'allowed');
    undo();
    expect(() => registerSubjectAuthorizer(kind, () => 'denied')()).not.toThrow();
  });
});
