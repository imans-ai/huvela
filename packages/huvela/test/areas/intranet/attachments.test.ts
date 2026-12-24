/**
 * Attachments and images of the intranet through its entry point: images with their `display` and
 * `thumb` renditions in one immutable version and PDF files, on announcements, posts and comments;
 * every link issued through the intranet's subject authorizers, so a reader outside the visibility
 * gets none (by the entry point's links or by the documents kernel's own); a page of cards linked
 * in one batch; the alternative-text warning; withdrawal, leavers, own deletion and disposal; typed
 * errors; audit events.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS, WARNING_CODES, announcementDraft, appeal, attachmentLinks, checkPublication, comment, confirmGuidelines, decide, deleteOwn, feed, moderationCase, publication, publish, report,
  saveAnnouncement, saveIssuer, savePost, submitForReview, thread, withdraw,
} from '../../../server/areas/intranet';
import { privacy as intranetPrivacy } from '../../../server/areas/intranet/privacy';
import { intranetAttachment } from '../../../server/areas/intranet/publications/schema';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { type ReadLink, documentsOf, readLink } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentPrivacy } from '../../../server/kernel/documents/privacy';
import { document, documentRendition } from '../../../server/kernel/documents/schema';
import type { Id } from '../../../server/kernel/ids';
import { approveDisposal, executeDisposal, proposeDisposal, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, manualClock } from '../../../server/kernel/time';
import linksRoute from '../../../server/api/huvela/ui/intranet/attachments/links.get';
import { type TestContext, auditEventsOf, describeAccessCases, expectAuditEvent, expectImmutable, testLegalEntities } from '../../support';
import { jpeg, pdf, photo, upload, webp } from './images';
import { announcement, grantProfile, world } from './world';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('documents', documentDefaults));
  cleanups.push(registerProcessingDeclarations([
    ...documentPrivacy.map(declaration => ({ module: 'documents', declaration })),
    ...intranetPrivacy.map(declaration => ({ module: 'intranet', declaration })),
  ]));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/** Monday 16 November 2026, 10:00 in São Paulo: inside working hours. */
const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const READER: PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.post'];
const MODERATOR: PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.moderate'];
const ALL_WARNINGS = [...WARNING_CODES];
const p = (text: string) => `<p>${text}</p>`;

async function setUp() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await grantProfile(w.t, w.comms, 'intranet.communicator', [w.first]);
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  const ana = await w.user('ana', READER);
  const bia = await w.user('bia', READER);
  const caio = await w.user('caio', READER);
  const agency = await w.user('agency', READER);
  const leaver = await w.user('leaver', READER);
  const moderator = await w.t.asUser(w.reviewer.session.user, { permissions: MODERATOR });
  const appealModerator = await w.t.asUser({ id: 'appeal-moderator' }, { permissions: MODERATOR });
  return { ...w, clock, entity, ana, bia, caio, agency, leaver, moderator, appealModerator };
}

type Setting = Awaited<ReturnType<typeof setUp>>;

/** The bytes a read link points to, from the fake storage. */
async function bytesBehind(t: TestContext, link: ReadLink): Promise<Uint8Array | null> {
  const key = decodeURIComponent(link.url.replace('fake-storage://read/', '').split('?')[0]!);
  const stored = await t.storage.read(key);
  return stored ? new Uint8Array(await new Response(stored.stream).arrayBuffer()) : null;
}

const bytesOf = (file: { content: string }) => new Uint8Array(Buffer.from(file.content, 'base64'));

/** A safety announcement with two photos (one without alternative text) and a PDF, published. */
async function published(s: Setting) {
  const first = photo('extintor', { altText: 'Extintor ao lado da prensa 3' });
  const second = photo('saida');
  const manual = { file: upload('manual-da-prensa.pdf', pdf('manual')) };
  const saved = await saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement({ title: 'Novos extintores na fábrica', category: 'safety' }), attachments: [first, second, manual] });
  const draft = await announcementDraft(s.comms.ctx, { id: saved.id });
  await publish(s.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
  return { id: saved.id, first, second, manual, draft };
}

describe('announcements with images and files', () => {
  it('retains each upload name when the document bytes are identical', async () => {
    const s = await setUp();
    const first = photo('first');
    const saved = await saveAnnouncement(s.comms.ctx, {
      issuerId: s.entity.id, ...announcement({ title: 'Safety photos' }),
      attachments: [first, { ...first, file: { ...first.file, name: 'second.jpg' } }],
    });
    const draft = await announcementDraft(s.comms.ctx, { id: saved.id });
    expect(draft.attachments.map(item => item.fileName)).toEqual([first.file.name, 'second.jpg']);
  });

  it('hides only the reported attachment and restores it on dismissal', async () => {
    const s = await setUp();
    const { id } = await published(s);
    const [image, sibling, file] = (await publication(s.ana.ctx, { id })).attachments;
    const target = { kind: 'attachment' as const, id: image!.documentId };
    const [stored] = await s.t.db.select({ versionId: intranetAttachment.documentVersionId }).from(intranetAttachment).where(eq(intranetAttachment.id, image!.id));
    await expect(report(s.caio.ctx, { target, reason: 'my_image' })).rejects.toMatchObject({ code: 'not_found' });
    const result = await expectAuditEvent(s.t, { action: 'intranet.content.reported' },
      () => report(s.ana.ctx, { target, reason: 'my_image' }));
    expect(result.hidden).toBe(true);
    expect((await publication(s.bia.ctx, { id })).attachments).toEqual([expect.objectContaining({ id: sibling!.id }), expect.objectContaining({ id: file!.id })]);
    expect((await feed(s.bia.ctx, {})).items.find(item => item.id === id)?.attachments.map(item => item.id)).toEqual([sibling!.id, file!.id]);
    expect(Object.keys(await attachmentLinks(s.bia.ctx, { ids: [image!.id, file!.id] }))).toEqual([file!.id]);
    await expect(readLink(s.bia.ctx, { versionId: stored!.versionId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(readLink(s.comms.ctx, { versionId: stored!.versionId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(decide(s.bia.ctx, { caseId: result.caseId, outcome: 'dismiss' })).rejects.toMatchObject({ code: 'no_permission' });
    await expectAuditEvent(s.t, { action: 'intranet.moderation_case.decided' },
      () => decide(s.moderator.ctx, { caseId: result.caseId, outcome: 'dismiss' }));
    expect((await publication(s.bia.ctx, { id })).attachments.map(item => item.id)).toEqual([image!.id, sibling!.id, file!.id]);
    expect(await attachmentLinks(s.bia.ctx, { ids: [image!.id] })).toHaveProperty(image!.id);
  });

  it('keeps the same attachment case across revisions and lets the author appeal without seeing the reporter', async () => {
    const s = await setUp();
    const { id } = await published(s);
    const [image] = (await publication(s.ana.ctx, { id })).attachments;
    const target = { kind: 'attachment' as const, id: image!.documentId };
    const { caseId, hidden } = await report(s.ana.ctx, { target, reason: 'spam', note: 'Private reporter note' });
    expect(hidden).toBe(false);
    const mod = s.moderator;
    const original = await moderationCase(mod.ctx, { id: caseId });
    expect(original).toMatchObject({ target, attachmentLink: { disposition: 'inline' } });
    expect(original.outcomes).not.toContain('lock_comments');
    const removed = await decide(mod.ctx, { caseId, outcome: 'remove', reason: 'Não publicar esta imagem.' });
    await saveAnnouncement(s.comms.ctx, { id, ...announcement({ title: 'Comunicado atualizado', category: 'safety' }) });
    const draft = await announcementDraft(s.comms.ctx, { id });
    await publish(s.comms.ctx, { id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
    expect((await publication(s.bia.ctx, { id })).attachments).toHaveLength(2);
    const author = await publication(s.comms.ctx, { id });
    expect(author.attachmentDecisions).toEqual([expect.objectContaining({ caseId, canAppeal: true, reason: 'Não publicar esta imagem.' })]);
    expect(JSON.stringify(author.attachmentDecisions)).not.toContain('Private reporter note');
    expect((await publication(s.bia.ctx, { id })).attachmentDecisions).toEqual([]);
    await appeal(s.comms.ctx, { caseId, text: 'O arquivo está correto.' }, { expectedVersion: removed.version });
    await expect(decide(mod.ctx, { caseId, outcome: 'reverse', reason: 'Revisto.' })).rejects.toMatchObject({ details: { rule: 'appeal_decider_excluded' } });
    await decide(s.appealModerator.ctx, { caseId, outcome: 'reverse', reason: 'Revisto por outra pessoa.' });
    const restored = (await publication(s.bia.ctx, { id })).attachments.find(file => file.documentId === target.id);
    expect(restored?.id).not.toBe(image!.id);
    expect(restored?.image).toMatchObject({ disposition: 'inline' });
  });

  it('disposes of images of children at twelve months without deleting the announcement or PDF', async () => {
    const s = await setUp();
    const input = {
      issuerId: s.entity.id,
      ...announcement({ title: 'Visita das famílias' }),
      showsChildren: true,
      imageAuthorization: { reference: 'Autorização dos responsáveis arquivada' },
      attachments: [photo('visita', { altText: 'Visita das famílias à fábrica' }), { file: upload('programa.pdf', pdf('programa')) }],
    };
    const saved = await saveAnnouncement(s.comms.ctx, input);
    const release = async () => {
      const submitted = await submitForReview(s.comms.ctx, { id: saved.id });
      const status = await caseState(s.reviewer.ctx, { caseId: submitted.approvalCaseId! });
      await decideCase(s.reviewer.ctx, { caseId: submitted.approvalCaseId!, outcome: 'approved' }, { expectedVersion: status!.version });
      return publish(s.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS });
    };
    const published = await release();
    const before = await publication(s.ana.ctx, { id: saved.id });
    const image = before.attachments[0]!;
    expect(before).not.toHaveProperty('imageAuthorization');
    const link = (await attachmentLinks(s.ana.ctx, { ids: [image.id] }))[image.id]!;
    // An editorial revision keeping the file does not restart its clock.
    s.clock.advance(Duration.hours(24));
    await saveAnnouncement(s.comms.ctx, { ...input, ...announcement({ title: 'Visita das famílias: atualização' }), id: saved.id, attachments: undefined }, { expectedVersion: published.version });
    await release();
    s.clock.advance(Duration.hours(363 * 24));
    const officer = await s.t.asUser({ id: 'privacy-officer' }, { permissions: ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve'] });
    expect(await proposeDisposal(officer.ctx, {})).toBeNull();
    s.clock.advance(Duration.hours(24));
    const batch = (await proposeDisposal(officer.ctx, {}))!;
    await approveDisposal(officer.ctx, { batchId: batch.id });
    await executeDisposal(officer.ctx, { batchId: batch.id });
    expect((await publication(s.ana.ctx, { id: saved.id })).attachments.map(item => item.fileName)).toEqual(['programa.pdf']);
    expect(await attachmentLinks(s.ana.ctx, { ids: [image.id] })).toEqual({});
    expect(await bytesBehind(s.t, link)).toBeNull();
  });
  it('keeps an image with its renditions in one version, and serves each rendition to a reader', async () => {
    const s = await setUp();
    const { id, first, draft } = await published(s);
    expect(draft.attachments.map(item => [item.kind, item.fileName, item.altText, item.width, item.height])).toEqual([
      ['image', 'extintor.jpg', 'Extintor ao lado da prensa 3', 1600, 1200],
      ['image', 'saida.jpg', null, 1600, 1200],
      ['file', 'manual-da-prensa.pdf', null, null, null],
    ]);
    // The editor's thumbnails, the reader's display images.
    expect(await bytesBehind(s.t, draft.attachments[0]!.image!)).toEqual(bytesOf(first.thumb));
    const view = await publication(s.ana.ctx, { id });
    const [image, , file] = view.attachments;
    expect(image).toMatchObject({ kind: 'image', altText: 'Extintor ao lado da prensa 3', image: { disposition: 'inline' } });
    expect(await bytesBehind(s.t, image!.image!)).toEqual(bytesOf(first.display));
    expect(file).toMatchObject({ kind: 'file', mediaType: 'application/pdf', image: null });
    const links = await attachmentLinks(s.ana.ctx, { ids: [image!.id, file!.id] });
    expect(await bytesBehind(s.t, links[image!.id]!)).toEqual(bytesOf(first.file));
    expect(await bytesBehind(s.t, links[file!.id]!)).toEqual(pdf('manual'));
    expect(links[file!.id]!.disposition).toBe('attachment');
    // A file has no thumbnail: asking one leaves it out.
    expect(Object.keys(await attachmentLinks(s.ana.ctx, { ids: [file!.id], rendition: 'thumb' }))).toEqual([]);
    await expectImmutable(s.t, intranetAttachment);
  });

  it('links a page of cards in one batch, with thumbnails', async () => {
    const s = await setUp();
    const { id, first } = await published(s);
    const card = (await feed(s.bia.ctx, {})).items.find(item => item.id === id)!;
    expect(card.attachments.map(item => item.kind)).toEqual(['image', 'image', 'file']);
    expect(await bytesBehind(s.t, card.attachments[0]!.image!)).toEqual(bytesOf(first.thumb));
  });

  it('gives a reader outside the visibility no link, through the entry point or the documents kernel', async () => {
    const s = await setUp();
    const { id, draft } = await published(s);
    const ids = draft.attachments.map(item => item.id);
    const versionIds = (await s.t.db.select({ id: intranetAttachment.documentVersionId }).from(intranetAttachment).where(eq(intranetAttachment.publicationId, id as Id))).map(row => row.id);
    // Caio works for the other Legal Entity, outside the Audience; the agency's worker and a leaver see nothing.
    for (const outsider of [s.caio, s.agency, s.leaver]) {
      await expect(publication(outsider.ctx, { id })).rejects.toMatchObject({ code: 'not_found' });
      expect(await attachmentLinks(outsider.ctx, { ids })).toEqual({});
      await expect(readLink(outsider.ctx, { versionId: versionIds[0]! })).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(Object.keys(await attachmentLinks(s.ana.ctx, { ids }))).toHaveLength(3);
  });

  it('shows a draft\'s files to its editors only, and none to anyone after a withdrawal', async () => {
    const s = await setUp();
    const saved = await saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement(), attachments: [photo('ceia', { altText: 'Mesa da ceia' })] });
    const draft = await announcementDraft(s.comms.ctx, { id: saved.id });
    const ids = draft.attachments.map(item => item.id);
    expect(await attachmentLinks(s.ana.ctx, { ids })).toEqual({});
    expect(Object.keys(await attachmentLinks(s.comms.ctx, { ids }))).toEqual(ids);
    const done = await publish(s.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
    expect(Object.keys(await attachmentLinks(s.ana.ctx, { ids }))).toEqual(ids);
    await withdraw(s.comms.ctx, { id: saved.id, reason: 'Publicado por engano' }, { expectedVersion: done.version });
    expect(await attachmentLinks(s.ana.ctx, { ids })).toEqual({});
    expect(await attachmentLinks(s.comms.ctx, { ids })).toEqual({});
  });

  it('does not disclose files from an unpublished revision of a visible announcement', async () => {
    const s = await setUp();
    const { id } = await published(s);
    await saveAnnouncement(s.comms.ctx, {
      id,
      ...announcement({ title: 'Novos extintores na fábrica', category: 'safety' }),
      attachments: [{ file: upload('rascunho.pdf', pdf('rascunho')) }],
    });
    const draft = await announcementDraft(s.comms.ctx, { id });
    const attachment = draft.attachments[0]!;
    const [row] = await s.t.db.select().from(intranetAttachment).where(eq(intranetAttachment.id, attachment.id));
    expect(await attachmentLinks(s.ana.ctx, { ids: [attachment.id] })).toEqual({});
    await expect(readLink(s.ana.ctx, { versionId: row!.documentVersionId })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('warns about images without alternative text, until each has one', async () => {
    const s = await setUp();
    const saved = await saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement(), attachments: [photo('ceia'), { file: upload('cardapio.pdf', pdf('cardapio')) }] });
    const before = await checkPublication(s.comms.ctx, { id: saved.id });
    expect(before.warnings).toContainEqual({ code: 'missing_alternative_text', params: { count: 1 } });
    await expect(publish(s.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS.filter(code => code !== 'missing_alternative_text') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'unacknowledged_warnings' } });
    const draft = await announcementDraft(s.comms.ctx, { id: saved.id });
    const [image, file] = draft.attachments;
    // Keeping both by their Documents with a text on the image is a new version; the PDF takes no text.
    const edited = await expectAuditEvent(s.t, { action: 'intranet.publication.revised', subject: { id: saved.id }, changed: ['intranet_attachment.alt_text'] },
      () => saveAnnouncement(s.comms.ctx, {
        id: saved.id,
        ...announcement(),
        attachments: [{ documentId: image!.documentId, altText: 'Mesa posta para a ceia' }, { documentId: file!.documentId, altText: 'ignored' }],
      }, { expectedVersion: draft.version }));
    const after = await announcementDraft(s.comms.ctx, { id: saved.id });
    expect(after.currentNumber).toBe(2);
    expect(after.attachments.map(item => [item.documentId, item.altText])).toEqual([[image!.documentId, 'Mesa posta para a ceia'], [file!.documentId, null]]);
    expect((await checkPublication(s.comms.ctx, { id: saved.id })).warnings.map(item => item.code)).not.toContain('missing_alternative_text');
    // The same list again adds nothing; absent keeps it; an empty list removes every file.
    await saveAnnouncement(s.comms.ctx, { id: saved.id, ...announcement() }, { expectedVersion: edited.version });
    expect((await announcementDraft(s.comms.ctx, { id: saved.id })).currentNumber).toBe(2);
    const kept = await announcementDraft(s.comms.ctx, { id: saved.id });
    await saveAnnouncement(s.comms.ctx, { id: saved.id, ...announcement(), attachments: [] }, { expectedVersion: kept.version });
    const emptied = await announcementDraft(s.comms.ctx, { id: saved.id });
    expect([emptied.currentNumber, emptied.attachments]).toEqual([3, []]);
  });

  it('records the attachments in the command\'s audit event and each Document in its own', async () => {
    const s = await setUp();
    await expectAuditEvent(s.t, { action: 'intranet.publication.created', changed: ['intranet_attachment.document_id', 'intranet_attachment.position'] },
      () => saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement(), attachments: [photo('ceia', { altText: 'Mesa' })] }));
    const stored = (await auditEventsOf(s.t)).filter(event => event.action === 'documents.document.stored');
    expect(stored).toHaveLength(1);
    const [row] = await s.t.db.select().from(document).where(and(eq(document.organizationId, s.t.organization.id), eq(document.typeCode, 'intranet_attachment')));
    expect(row).toMatchObject({ dataClass: 'internal_content', subjectKind: 'intranet_publication_attachment', personId: null, legalEntityId: s.first, retentionRule: 'intranet.official_communication' });
    expect((await s.t.db.select().from(documentRendition).where(eq(documentRendition.documentId, row!.id))).map(item => item.name).sort()).toEqual(['display', 'thumb']);
  });
});

describe('what an upload may be, with typed errors naming the field', () => {
  async function refused(s: Setting, attachments: Parameters<typeof saveAnnouncement>[1]['attachments']) {
    return saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement(), attachments });
  }

  it('refuses location metadata, missing or oversized renditions, large images, other files and too many', async () => {
    const s = await setUp();
    const rule = (name: string, path: (string | number)[]) => ({ code: 'invalid_input', details: { rule: name, issues: [expect.objectContaining({ path: path.map(String) })] } });
    await expect(refused(s, [photo('gps', { gps: true })])).rejects.toMatchObject(rule('attachment_location_metadata', ['attachments', 0, 'file']));
    await expect(refused(s, [{ ...photo('a'), thumb: null }])).rejects.toMatchObject(rule('attachment_renditions_required', ['attachments', 0, 'thumb']));
    await expect(refused(s, [{ ...photo('a'), display: upload('big.webp', webp(4000, 3000)) }])).rejects.toMatchObject(rule('attachment_rendition_too_large', ['attachments', 0, 'display']));
    await expect(refused(s, [{ ...photo('a'), file: upload('huge.jpg', jpeg(9000, 6000)) }])).rejects.toMatchObject(rule('attachment_image_too_large', ['attachments', 0, 'file']));
    await expect(refused(s, [{ file: upload('pagina.html', new TextEncoder().encode('<html></html>')) }])).rejects.toMatchObject(rule('attachment_unsupported_file', ['attachments', 0, 'file']));
    await expect(refused(s, [{ file: upload('m.pdf', pdf()), thumb: upload('t.webp', webp(10, 10)) }])).rejects.toMatchObject(rule('attachment_renditions_for_images', ['attachments', 0, 'thumb']));
    await expect(refused(s, [{ ...photo('a'), altText: 'x'.repeat(ATTACHMENT_LIMITS.altTextMax + 1) }])).rejects.toMatchObject(rule('attachment_alt_text_too_long', ['attachments', 0, 'altText']));
    await expect(refused(s, Array.from({ length: ATTACHMENT_LIMITS.perPublication + 1 }, (_, index) => photo(`f${index}`)))).rejects.toMatchObject(rule('too_many_attachments', ['attachments']));
    await expect(refused(s, [{ documentId: '00000000-0000-4000-8000-000000000000' as Id }])).rejects.toMatchObject(rule('attachment_unknown', ['attachments', 0, 'documentId']));
    // Nothing was stored.
    expect(await s.t.db.select().from(document).where(and(eq(document.organizationId, s.t.organization.id), eq(document.typeCode, 'intranet_attachment')))).toEqual([]);
  });
});

describe('the links route', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/intranet/attachments/links',
    route: linksRoute,
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      const [entity] = await testLegalEntities(t, 1);
      const issuer = await saveIssuer(t.ctx, { kind: 'legal_entity', referenceId: entity!, name: 'Empresa' });
      const saved = await saveAnnouncement(t.ctx, { issuerId: issuer.id, ...announcement(), attachments: [{ file: upload('manual.pdf', pdf('manual')) }] });
      const draft = await announcementDraft(t.ctx, { id: saved.id });
      return { query: { ids: draft.attachments.map(item => item.id).join(',') } };
    },
    // Links are a batch: what another Organization asks for is left out, as if it did not exist.
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({});
    },
  });
});

describe('posts and comments with images and files', () => {
  it('shows a reader’s image attachment in an announcement thread when comments are open', async () => {
    const s = await setUp();
    const draft = await saveAnnouncement(s.comms.ctx, { issuerId: s.entity.id, ...announcement(), commentsOpen: true });
    await publish(s.comms.ctx, { id: draft.id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
    await confirmGuidelines(s.bia.ctx, { version: 1 });
    const image = photo('festa', { altText: 'Enfeites da festa' });
    await comment(s.bia.ctx, { publicationId: draft.id, bodyHtml: p('Oba!'), attachments: [image] });

    expect(await publication(s.ana.ctx, { id: draft.id })).toMatchObject({ commentsOpen: true, comments: 1 });
    const view = await thread(s.ana.ctx, { publicationId: draft.id });
    const attachment = view.comments[0]!.attachments[0]!;
    expect(attachment).toMatchObject({ kind: 'image', altText: 'Enfeites da festa' });
    expect(await bytesBehind(s.t, attachment.image!)).toEqual(bytesOf(image.display));
  });

  async function posted(s: Setting) {
    for (const user of [s.ana, s.bia]) await confirmGuidelines(user.ctx, { version: 1 });
    const image = photo('corrida', { altText: 'Grupo na linha de chegada' });
    const saved = await savePost(s.ana.ctx, { bodyHtml: p('A corrida de sábado foi ótima!'), attachments: [image] });
    return { ...saved, image };
  }

  it('shows a post\'s photo to everyone the Mural admits, and nothing to the agency\'s worker', async () => {
    const s = await setUp();
    const saved = await posted(s);
    const card = (await feed(s.bia.ctx, {})).items.find(item => item.id === saved.id)!;
    expect(card.attachments).toEqual([expect.objectContaining({ kind: 'image', altText: 'Grupo na linha de chegada' })]);
    expect(await bytesBehind(s.t, card.attachments[0]!.image!)).toEqual(bytesOf(saved.image.thumb));
    expect(await attachmentLinks(s.agency.ctx, { ids: [card.attachments[0]!.id] })).toEqual({});
    // An edit keeps the photo unless it says otherwise.
    const edited = await savePost(s.ana.ctx, { id: saved.id, bodyHtml: p('A corrida de sábado foi ótima! Próxima em dezembro.') }, { expectedVersion: saved.version });
    expect((await publication(s.bia.ctx, { id: saved.id })).attachments.map(item => item.documentId)).toEqual([card.attachments[0]!.documentId]);
    await savePost(s.ana.ctx, { id: saved.id, bodyHtml: p('Sem foto agora.'), attachments: [] }, { expectedVersion: edited.version });
    expect((await publication(s.bia.ctx, { id: saved.id })).attachments).toEqual([]);
  });

  it('takes files on a comment, shown with its text, and hides them once its author deletes it', async () => {
    const s = await setUp();
    const saved = await posted(s);
    const posting = await expectAuditEvent(s.t, { action: 'intranet.comment.posted', changed: ['intranet_attachment.document_id'] },
      () => comment(s.bia.ctx, { publicationId: saved.id, bodyHtml: p('O percurso está aqui.'), attachments: [{ file: upload('percurso.pdf', pdf('percurso')) }] }));
    const [shown] = (await thread(s.ana.ctx, { publicationId: saved.id })).comments;
    expect(shown!.attachments).toEqual([expect.objectContaining({ kind: 'file', fileName: 'percurso.pdf', image: null })]);
    const id = shown!.attachments[0]!.id;
    expect(Object.keys(await attachmentLinks(s.ana.ctx, { ids: [id] }))).toEqual([id]);
    await deleteOwn(s.bia.ctx, { kind: 'comment', id: posting.id }, { expectedVersion: posting.version });
    expect(await attachmentLinks(s.ana.ctx, { ids: [id] })).toEqual({});
    expect(Object.keys(await attachmentLinks(s.bia.ctx, { ids: [id] }))).toEqual([id]);
    await expect(comment(s.bia.ctx, { publicationId: saved.id, bodyHtml: p('Mais fotos'), attachments: Array.from({ length: ATTACHMENT_LIMITS.perComment + 1 }, (_, index) => photo(`c${index}`)) }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'too_many_attachments' } });
  });

  it('checks each comment attachment separately, including in the Documents listing', async () => {
    const s = await setUp();
    const saved = await posted(s);
    const posting = await comment(s.bia.ctx, { publicationId: saved.id, bodyHtml: p('O percurso está aqui.'), attachments: [photo('mapa'), { file: upload('percurso.pdf', pdf('percurso')) }] });
    const [entry] = (await thread(s.ana.ctx, { publicationId: saved.id })).comments;
    const [image, sibling] = entry!.attachments;
    await report(s.ana.ctx, { target: { kind: 'attachment', id: image!.documentId }, reason: 'private_matter' });
    const [shown] = (await thread(s.ana.ctx, { publicationId: saved.id })).comments;
    expect(shown).toMatchObject({ bodyHtml: p('O percurso está aqui.'), attachments: [expect.objectContaining({ id: sibling!.id })] });
    expect(await attachmentLinks(s.ana.ctx, { ids: [image!.id, sibling!.id] })).toHaveProperty(sibling!.id);
    const docs = await documentsOf(s.ana.ctx, { subject: { kind: 'intranet_comment', id: posting.id } });
    expect(docs.map(doc => doc.id)).toEqual([sibling!.documentId]);
  });

  it('disposes of a deleted post\'s files with it, Documents and renditions included', async () => {
    const s = await setUp();
    const saved = await posted(s);
    const [row] = await s.t.db.select().from(intranetAttachment).where(eq(intranetAttachment.publicationId, saved.id as Id));
    const link = (await attachmentLinks(s.ana.ctx, { ids: [row!.id] }))[row!.id]!;
    await deleteOwn(s.ana.ctx, { kind: 'publication', id: saved.id }, { expectedVersion: saved.version });
    s.clock.advance(Duration.hours(31 * 24));
    const officer = await s.t.asUser({ id: 'privacy-officer' }, { permissions: ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve'] });
    const batch = (await proposeDisposal(officer.ctx, {}))!;
    await approveDisposal(officer.ctx, { batchId: batch.id });
    await executeDisposal(officer.ctx, { batchId: batch.id });
    expect(await s.t.db.select().from(intranetAttachment).where(eq(intranetAttachment.publicationId, saved.id as Id))).toEqual([]);
    expect(await s.t.db.select().from(document).where(eq(document.id, row!.documentId))).toEqual([]);
    expect(await bytesBehind(s.t, link)).toBeNull();
  });
});
