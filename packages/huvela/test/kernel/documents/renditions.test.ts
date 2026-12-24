/**
 * Named renditions, batched read links and the intranet's document types through the documents
 * entry point: a version holds `display` and `thumb` images beside its original,
 * immutable with it, and a rendition is only ever its own version's; `readLinks` serves a page of
 * versions in one call, asking the subject authorizer once per record and leaving out what the
 * reader may not see; `intranet_attachment` and `library_item` hold `internal_content` only;
 * disposal takes the renditions with their version.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { underDisposal } from '../../../server/kernel/audit';
import { accessLog } from '../../../server/kernel/audit/schema';
import {
  READ_LINKS_LIMIT, type ReadLink, type SubjectAction, type SubjectAuthorizer, readLink, readLinks, registerSubjectAuthorizer, storeDocument, storeVersion,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { privacy } from '../../../server/kernel/documents/privacy';
import { documentRendition } from '../../../server/kernel/documents/schema';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, defineSubjectKind, deterministicId, newId, subjectKinds } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, createTestContext, expectImmutable, grantFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);

/** A record kind of a fictional module (an announcement) that decides who sees its attachments. */
const publication = subjectKinds.register(defineSubjectKind('fixture_publication'), 'fixture');
const firstPost = deterministicId('fixture', 'post-1');
const secondPost = deterministicId('fixture', 'post-2');
const readers = new Map<Id, readonly string[]>([[firstPost, ['reader']], [secondPost, []]]);
const asked: { subjectId: Id; action: SubjectAction }[] = [];
const authorizer: SubjectAuthorizer = (ctx, { subjectId, action }) => {
  asked.push({ subjectId, action });
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : null;
  return userId !== null && (readers.get(subjectId) ?? []).includes(userId) ? 'allowed' : 'denied';
};

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
  cleanups.push(registerSubjectAuthorizer(publication, authorizer));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/** A PNG, a WebP and a PDF that the content check accepts (their signatures and a marker). */
const png = (marker: string) => new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...new TextEncoder().encode(marker)]);
const webp = (marker: string) => new TextEncoder().encode(`RIFF\u0000\u0000\u0000\u0000WEBP${marker}`);
const pdf = (marker: string) => new TextEncoder().encode(`%PDF-1.4\n% ${marker}\n%%EOF\n`);
const upload = (name: string, bytes: Uint8Array) => ({ name, content: Buffer.from(bytes).toString('base64') });

async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  return { legalEntityId: legalEntityId! };
}

/** An attachment of a publication: a photo with its display image and thumbnail. */
async function photo(t: TestContext, legalEntityId: Id, post: Id, marker: string) {
  return storeDocument(t.ctx, {
    type: 'intranet_attachment',
    legalEntityId,
    subject: { kind: publication, id: post },
    dataClass: 'internal_content',
    title: `Photo ${marker}`,
    file: upload(`${marker}.png`, png(`original-${marker}`)),
    renditions: { display: upload('display.webp', webp(`display-${marker}`)), thumb: upload('thumb.webp', webp(`thumb-${marker}`)) },
  });
}

/** The bytes a read link points to, from the fake storage. */
async function bytesBehind(t: TestContext, link: ReadLink): Promise<string> {
  const key = decodeURIComponent(link.url.replace('fake-storage://read/', '').split('?')[0]!);
  const stored = await t.storage.read(key);
  if (!stored) throw new Error(`nothing under ${key}`);
  return new TextDecoder().decode(new Uint8Array(await new Response(stored.stream).arrayBuffer()));
}

describe('renditions', () => {
  it('stores a display image and a thumbnail inside one version and serves each by name', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const stored = await photo(t, legalEntityId, firstPost, 'a');
    const versionId = stored.current!.id;
    const reader = await t.asUser({ id: 'reader' }, { permissions: [] });

    expect(await bytesBehind(t, await readLink(reader.ctx, { versionId }))).toContain('original-a');
    expect(await bytesBehind(t, await readLink(reader.ctx, { versionId, rendition: 'original' }))).toContain('original-a');
    const thumb = await readLink(reader.ctx, { versionId, rendition: 'thumb', inline: true });
    expect(thumb.disposition).toBe('inline');
    expect(await bytesBehind(t, thumb)).toContain('thumb-a');
    expect(await bytesBehind(t, await readLink(reader.ctx, { versionId, rendition: 'display' }))).toContain('display-a');
    // The owning module decides a rendition's read as it decides the original's.
    await expect(readLink(t.ctx, { versionId, rendition: 'thumb' })).rejects.toMatchObject({ code: 'not_found' });
    await expectImmutable(t, documentRendition);
  });

  it('belongs to its version: a newer version without one has none, and the older keeps its own', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const first = await photo(t, legalEntityId, firstPost, 'a');
    const second = await storeVersion(t.ctx, { documentId: first.id, file: upload('b.png', png('original-b')), reason: 'Sharper photo' }, { expectedVersion: first.version });
    const reader = await t.asUser({ id: 'reader' }, { permissions: [] });

    await expect(readLink(reader.ctx, { versionId: second.current!.id, rendition: 'thumb' })).rejects.toMatchObject({ code: 'not_found' });
    expect(await bytesBehind(t, await readLink(reader.ctx, { versionId: first.current!.id, rendition: 'thumb' }))).toContain('thumb-a');
    const rows = await t.db.select().from(documentRendition).where(eq(documentRendition.organizationId, t.organization.id));
    expect(rows.every(row => row.versionId === first.current!.id)).toBe(true);
  });

  it('accepts only images as renditions, before anything is stored', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const keys = t.storage.keys();
    await expect(storeDocument(t.ctx, {
      type: 'intranet_attachment',
      legalEntityId,
      subject: { kind: publication, id: firstPost },
      dataClass: 'internal_content',
      file: upload('notice.pdf', pdf('notice')),
      renditions: { thumb: upload('thumb.pdf', pdf('thumb')) },
    })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.documents.errors.file_rendition_not_image' });
    expect(t.storage.keys()).toEqual(keys);
  });
});

describe('the intranet\'s document types', () => {
  it('hold internal content only', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    for (const type of ['intranet_attachment', 'library_item']) {
      await expect(storeDocument(t.ctx, { type, legalEntityId, dataClass: 'employment', file: upload('x.pdf', pdf(type)) }))
        .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.documents.errors.type_class_mismatch' });
    }
    const item = await storeDocument(t.ctx, { type: 'library_item', legalEntityId, dataClass: 'internal_content', title: 'Manual da empilhadeira', file: upload('manual.pdf', pdf('manual')) });
    expect(item).toMatchObject({ type: 'library_item', dataClass: 'internal_content', state: 'issued' });
  });
});

describe('readLinks', () => {
  it('serves a page of versions in one call, asking each record once and leaving out what the reader may not see', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const a = await photo(t, legalEntityId, firstPost, 'a');
    const b = await photo(t, legalEntityId, firstPost, 'b');
    const c = await photo(t, legalEntityId, secondPost, 'c');
    const reader = await t.asUser({ id: 'reader' }, { permissions: [] });
    asked.length = 0;

    const links = await readLinks(reader.ctx, { documentVersionIds: [a.current!.id, b.current!.id, c.current!.id, newId()], rendition: 'thumb', inline: true });
    expect(Object.keys(links).sort()).toEqual([a.current!.id, b.current!.id].sort());
    expect(await bytesBehind(t, links[a.current!.id]!)).toContain('thumb-a');
    expect(await bytesBehind(t, links[b.current!.id]!)).toContain('thumb-b');
    expect(asked.map(item => item.subjectId).sort()).toEqual([firstPost, secondPost].sort());
    expect(asked.every(item => item.action === 'download')).toBe(true);

    const outsider = await t.asUser({ id: 'outsider' }, { permissions: [] });
    expect(await readLinks(outsider.ctx, { documentVersionIds: [a.current!.id, c.current!.id] })).toEqual({});
  });

  it('leaves out a version without the rendition asked for, and serves originals by default', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const a = await photo(t, legalEntityId, firstPost, 'a');
    const plain = await storeDocument(t.ctx, {
      type: 'intranet_attachment',
      legalEntityId,
      subject: { kind: publication, id: firstPost },
      dataClass: 'internal_content',
      file: upload('notice.pdf', pdf('notice')),
    });
    const reader = await t.asUser({ id: 'reader' }, { permissions: [] });

    expect(Object.keys(await readLinks(reader.ctx, { documentVersionIds: [a.current!.id, plain.current!.id], rendition: 'thumb' }))).toEqual([a.current!.id]);
    const originals = await readLinks(reader.ctx, { documentVersionIds: [a.current!.id, plain.current!.id] });
    expect(await bytesBehind(t, originals[plain.current!.id]!)).toContain('notice');
    expect(originals[plain.current!.id]!.disposition).toBe('attachment');
    expect(await readLinks(reader.ctx, { documentVersionIds: [] })).toEqual({});
  });

  it('writes the read of a sensitive class once for the batch, under the owning module\'s rule', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId, start: day('2024-01-02') });
    const certificate = (marker: string) => storeDocument(t.ctx, {
      type: 'medical_certificate',
      relationshipId: ana.relationshipId,
      subject: { kind: publication, id: firstPost },
      dataClass: 'health_occupational',
      file: upload(`${marker}.pdf`, pdf(marker)),
    });
    const first = await certificate('first');
    const second = await certificate('second');
    const reader = await t.asUser({ id: 'reader' }, { permissions: [] });

    const links = await readLinks(reader.ctx, { documentVersionIds: [first.current!.id, second.current!.id] });
    expect(Object.keys(links)).toHaveLength(2);
    const log = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'reader')));
    expect(log).toEqual([expect.objectContaining({ rule: 'fixture.subject_authorizer', access: 'download', dataClass: 'health_occupational', entryPoint: 'documents.readLinks' })]);
  });

  it('refuses more versions than one page holds', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const ids = Array.from({ length: READ_LINKS_LIMIT + 1 }, () => newId());
    await expect(readLinks(t.ctx, { documentVersionIds: ids })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.documents.errors.too_many_links' });
  });
});

describe('disposal', () => {
  it('takes a version\'s renditions and their files with it', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    const ana = t.people.addRelationship({ name: 'Ana Teste', legalEntityId, start: day('2024-01-02') });
    await storeDocument(t.ctx, {
      type: 'other',
      relationshipId: ana.relationshipId,
      dataClass: 'employment',
      file: upload('badge.png', png('badge')),
      renditions: { thumb: upload('thumb.png', png('badge-thumb')) },
    });
    const [declaration] = privacy;
    const dispose = defineCommand('test.renditionsDispose', async (ctx, input: { personId: Id }) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, () => declaration.erase(ctx, input.personId, { legalEntityId }));
    });
    await dispose(t.ctx, { personId: ana.personId });
    expect(await t.db.select().from(documentRendition).where(eq(documentRendition.organizationId, t.organization.id))).toEqual([]);
    expect(t.storage.keys()).toEqual([]);
  });
});
