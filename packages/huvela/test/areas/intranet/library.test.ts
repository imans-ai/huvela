import { expect, it } from 'vitest';
import { WARNING_CODES, archiveLibraryItem, library, libraryItem, moveLibraryItem, publish, publishLibraryVersion, saveAnnouncement, saveEvent, saveFolder, saveIssuer, saveLibraryItem, saveSpace } from '../../../server/areas/intranet';
import { registerPublishedArticles } from '../../../server/areas/intranet/ports';
import { readLink, readLinks } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentPrivacy } from '../../../server/kernel/documents/privacy';
import { search } from '../../../server/kernel/nav';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import libraryItemRoute from '../../../server/api/huvela/ui/intranet/library/[id].get';
import { describeAccessCases, expectAuditEvent, grantFor, linkFor } from '../../support';
import { VIEW, announcement, day, world } from './world';

const manage = 'huvela.intranet.library_manage';
const pdf = (name: string) => ({ name, content: Buffer.from('%PDF-1.7\n%%EOF').toString('base64') });

registerDefaults('documents', documentDefaults);
registerProcessingDeclarations(documentPrivacy.map(declaration => ({ module: 'documents', declaration })));

it('publishes explicitly and protects the current file, draft and history at the Documents entry point', async () => {
  const w = await world();
  const manager = await w.t.asUser({ id: 'library-manager', name: 'Library manager' }, { permissions: [VIEW, manage, 'huvela.audiences.use'] });
  await grantFor(w.t, manager, { capabilities: [manage], legalEntityIds: [w.first] });
  const ana = await w.user('ana');
  const bia = await w.user('bia');
  const caio = await w.user('caio');
  const folder = await saveFolder(manager.ctx, { name: 'Segurança', audience: { groups: [], persons: [w.people.ana.personId] } });
  const draft = await saveLibraryItem(manager.ctx, {
    folderId: folder.id, title: 'Manutenção preventiva', kind: 'document', legalEntityId: w.first,
    stewardPersonId: w.people.comms.personId, file: pdf('original.pdf'),
  });
  const steward = await w.t.asUser(w.comms.session.user, { permissions: [VIEW] });
  await expect(libraryItem(bia.ctx, { id: draft.id })).rejects.toMatchObject({ code: 'not_found' });
  const first = draft.draft?.documentVersionId;
  expect(first).toBeTruthy();
  await expect(readLink(bia.ctx, { versionId: first! })).rejects.toMatchObject({ code: 'not_found' });
  const published = await expectAuditEvent(w.t, { action: 'intranet.library_item.published', subject: { kind: 'intranet_library_item', id: draft.id } },
    () => publishLibraryVersion(steward.ctx, { id: draft.id }, { expectedVersion: draft.version }));
  expect((await library(ana.ctx, {})).folders).toMatchObject([{ id: folder.id, count: 1 }]);
  expect((await library(bia.ctx, {})).folders).toEqual([]);
  await expect(saveFolder(manager.ctx, { id: folder.id, name: 'Ciclo', parentId: folder.id })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'invalid_parent' } });
  await expect(readLink(bia.ctx, { versionId: first! })).rejects.toMatchObject({ code: 'not_found' });
  expect(await readLinks(bia.ctx, { documentVersionIds: [first!] })).toEqual({});
  expect(await readLink(ana.ctx, { versionId: first! })).toHaveProperty('url');
  await expect(readLink(caio.ctx, { versionId: first! })).rejects.toMatchObject({ code: 'not_found' });
  const second = await saveLibraryItem(steward.ctx, { id: draft.id, file: pdf('revised.pdf') }, { expectedVersion: published.version });
  expect((await libraryItem(ana.ctx, { id: draft.id })).current?.documentVersionId).toBe(first);
  expect((await libraryItem(ana.ctx, { id: draft.id })).draft).toBeNull();
  await expect(readLink(ana.ctx, { versionId: second.draft!.documentVersionId! })).rejects.toMatchObject({ code: 'not_found' });
  await expect(moveLibraryItem(manager.ctx, { id: draft.id, folderId: folder.id }, { expectedVersion: published.version })).rejects.toMatchObject({ code: 'version_conflict' });
  await publishLibraryVersion(steward.ctx, { id: draft.id, changeNote: 'Novo formulário' }, { expectedVersion: second.version });
  await expect(readLink(ana.ctx, { versionId: first! })).rejects.toMatchObject({ code: 'not_found' });
  expect(await readLink(steward.ctx, { versionId: first! })).toHaveProperty('url');
  expect((await search(ana.ctx, { text: 'manutencao', groups: ['intranet.library_items'] })).groups).toMatchObject([{ hits: [{ title: 'Manutenção preventiva' }] }]);
  expect((await search(bia.ctx, { text: 'manutencao', groups: ['intranet.library_items'] })).groups).toEqual([]);
  await archiveLibraryItem(manager.ctx, { id: draft.id });
  expect((await library(ana.ctx, {})).folders).toEqual([]);
});

it('uses each search source’s visibility and shows Articles without making Library Items', async () => {
  const w = await world();
  const ana = await w.user('ana');
  const bia = await w.user('bia');
  const former = await w.user('leaver');
  const host = await w.t.asUser({ id: 'library-events-host' }, { permissions: [VIEW, 'huvela.intranet.events_manage'] });
  await linkFor(w.t, host, w.t.people.addRelationship({ name: 'Events host', legalEntityId: w.first, start: day('2024-01-01') }).personId);
  const { id: spaceId } = await saveSpace(w.comms.ctx, { name: 'Sala de prevenção', description: 'Material de prevenção', audience: { persons: [w.people.ana.personId, w.people.comms.personId] } });
  await saveEvent(host.ctx, { title: 'Encontro de prevenção', bodyHtml: '<p>Conversa</p>', place: 'Auditório', timing: { zone: 'America/Sao_Paulo', startsAt: '2026-12-04T17:00:00Z', endsAt: '2026-12-04T18:00:00Z' } });
  const issuer = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel' });
  const notice = await saveAnnouncement(w.comms.ctx, { ...announcement({ title: 'Comunicado de prevenção' }), issuerId: issuer.id, spaceId, audience: { persons: [w.people.ana.personId] } });
  await publish(w.comms.ctx, { id: notice.id, acknowledged: [...WARNING_CODES] });
  await saveAnnouncement(w.comms.ctx, { ...announcement({ title: 'Rascunho de prevenção' }), issuerId: issuer.id, spaceId });
  const article = { key: 'prevencao', title: 'Orientação de prevenção', summary: 'Ajuda para trabalhadores', href: '/huvela/me/services/articles/prevencao' };
  const restore = registerPublishedArticles(async ctx => ctx.actor.kind === 'user' && ctx.actor.userId === ana.session.user.id ? [article] : []);
  try {
    expect(await library(ana.ctx, { tab: 'articles' })).toEqual({ items: [], folders: [], path: [], articles: [article] });
    expect((await library(bia.ctx, { tab: 'articles' })).articles).toEqual([]);
    expect((await search(ana.ctx, { text: 'prevencao' })).groups).toMatchObject([
      { key: 'intranet.publications', hits: [{ title: 'Comunicado de prevenção' }] },
      { key: 'intranet.spaces', hits: [{ title: 'Sala de prevenção' }] },
      { key: 'intranet.events', hits: [{ title: 'Encontro de prevenção' }] },
    ]);
    expect((await search(bia.ctx, { text: 'prevencao' })).groups).toMatchObject([{ key: 'intranet.events' }]);
    expect((await search(former.ctx, { text: 'prevencao' })).groups).toEqual([]);
  }
  finally {
    restore();
  }
});

describeAccessCases({ name: 'GET intranet/library/[id]', route: libraryItemRoute, arrange: async () => ({ params: { id: '10000000-0000-4000-8000-000000000001' } }) });
