/**
 * Posts and the `interactions` group of the intranet through their entry points: the Community
 * Guidelines before the first post, comment or reaction; the Mural made on first use; comments with
 * one level of replies; reactions; mentions as chips or plain text; the batched "comments on my
 * post"; the rate limits; the word list's hold; own deletion and restoring; typed errors; audit
 * events; and the routes' access cases.
 */
import type { PermissionCode } from '@imans/app-kit';
import { describe, expect, it } from 'vitest';
import {
  WARNING_CODES, comment, composer, confirmGuidelines, deleteOwn, editComment, feed, guidelines, publication, publish, restoreOwn, saveAnnouncement, saveIssuer,
  savePost, saveWordList, setReaction, spaces, thread,
} from '../../../server/areas/intranet';
import { myNotifications } from '../../../server/kernel/notifications';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, manualClock } from '../../../server/kernel/time';
import { ensureDefaults } from '../../../server/kernel/seeding';
import threadRoute from '../../../server/api/huvela/ui/intranet/threads/[publicationId].get';
import composerRoute from '../../../server/api/huvela/ui/intranet/composer.get';
import { describeAccessCases, expectAuditEvent, expectImmutable, testLegalEntities } from '../../support';
import { intranetCommentRevision, intranetGuidelinesVersion } from '../../../server/areas/intranet/interactions/schema';
import { type World, world } from './world';

/** Monday 16 November 2026, 10:00 in São Paulo. */
const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const READER: PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.post'];
const p = (text: string) => `<p>${text}</p>`;

async function setUp() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await ensureDefaults(w.t.ctx);
  const ana = await w.user('ana', READER);
  const bia = await w.user('bia', READER);
  const caio = await w.user('caio', READER);
  const agency = await w.user('agency', READER);
  return { ...w, clock, ana, bia, caio, agency };
}

type Setting = Awaited<ReturnType<typeof setUp>>;

async function confirm(...users: { ctx: World['comms']['ctx'] }[]) {
  for (const user of users) await confirmGuidelines(user.ctx, { version: 1 });
}

describe('the Community Guidelines before taking part', () => {
  it('are confirmed before the first post, never before reading', async () => {
    const s = await setUp();
    expect(await guidelines(s.ana.ctx, {})).toMatchObject({ version: 1, bodyHtml: null, confirmed: false });
    expect((await composer(s.ana.ctx, {})).guidelines).toEqual({ version: 1, confirmed: false });
    await expect(savePost(s.ana.ctx, { bodyHtml: p('Bom dia, pessoal!') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'guidelines_required', version: 1 } });
    await expect(confirmGuidelines(s.ana.ctx, { version: 2 })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(s.t, { action: 'intranet.guidelines.confirmed', subject: { kind: 'intranet_guidelines', personId: s.people.ana.personId } },
      () => confirmGuidelines(s.ana.ctx, { version: 1 }));
    expect((await guidelines(s.ana.ctx, {})).confirmed).toBe(true);
    // Reading needs nothing: the feed answers before and after.
    expect((await feed(s.bia.ctx, {})).items).toEqual([]);
    await expectImmutable(s.t, intranetGuidelinesVersion);
  });
});

describe('posts in the Mural', () => {
  it('makes the Mural on the first post and shows the post to everyone it admits', async () => {
    const s = await setUp();
    await confirm(s.ana);
    expect((await composer(s.ana.ctx, {})).muralPending).toBe(true);
    const saved = await expectAuditEvent(s.t, { action: 'intranet.post.published', subject: { kind: 'intranet_publication' } },
      () => savePost(s.ana.ctx, { bodyHtml: p('Bom dia, pessoal! A cantina abriu o café da manhã.') }));
    expect(saved.held).toBe(false);
    expect((await spaces(s.bia.ctx, {})).items.map(item => item.name)).toContain('Mural');
    const view = await composer(s.ana.ctx, {});
    expect(view.muralPending).toBe(false);
    expect(view.spaces.map(item => [item.name, item.mural])).toEqual([['Mural', true]]);
    // Employees of both Legal Entities read it; the agency's external worker is outside the Mural.
    for (const reader of [s.bia, s.caio]) {
      const [card] = (await feed(reader.ctx, {})).items;
      expect(card).toMatchObject({ id: saved.id, kind: 'post', title: '', excerpt: 'Bom dia, pessoal! A cantina abriu o café da manhã.', comments: 0, commentsOpen: true });
    }
    expect((await feed(s.agency.ctx, {})).items).toEqual([]);
    await confirm(s.agency);
    await expect(savePost(s.agency.ctx, { bodyHtml: p('Oi') })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'cannot_post_here' } });
    expect((await composer(s.agency.ctx, {})).spaces).toEqual([]);
    // The Company Space holds announcements only.
    const company = (await spaces(s.ana.ctx, {})).items.find(item => item.builtIn)!;
    await expect(savePost(s.ana.ctx, { spaceId: company.id, bodyHtml: p('Oi') })).rejects.toMatchObject({ code: 'no_access' });
  });

  it('edits the author\'s own post as a revision, shown edited, with a version check', async () => {
    const s = await setUp();
    await confirm(s.ana, s.bia);
    const saved = await savePost(s.ana.ctx, { bodyHtml: p('Alguém tem carona para Manaus?') });
    await expect(savePost(s.bia.ctx, { id: saved.id, bodyHtml: p('Não') }, { expectedVersion: saved.version })).rejects.toMatchObject({ code: 'no_access' });
    await expect(savePost(s.ana.ctx, { id: saved.id, bodyHtml: p('Alguém tem carona?') }, { expectedVersion: saved.version + 5 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(s.t, { action: 'intranet.post.edited', subject: { id: saved.id } },
      () => savePost(s.ana.ctx, { id: saved.id, bodyHtml: p('Alguém tem carona para o centro?') }, { expectedVersion: saved.version }));
    const view = await publication(s.bia.ctx, { id: saved.id });
    expect(view).toMatchObject({ kind: 'post', bodyHtml: p('Alguém tem carona para o centro?'), versionNumber: 2, canEdit: false, post: { mine: false, deleted: false } });
    expect((await publication(s.ana.ctx, { id: saved.id })).canEdit).toBe(true);
    await expect(savePost(s.ana.ctx, { bodyHtml: '<p>   </p>' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'body_required' } });
  });

  it('limits a person to five posts an hour', async () => {
    const s = await setUp();
    await confirm(s.ana);
    for (let index = 0; index < 5; index++) {
      await savePost(s.ana.ctx, { bodyHtml: p(`Aviso ${index + 1}`) });
      s.clock.advance(Duration.minutes(5));
    }
    await expect(savePost(s.ana.ctx, { bodyHtml: p('Aviso 6') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'rate_limited' } });
    s.clock.advance(Duration.minutes(40));
    await expect(savePost(s.ana.ctx, { bodyHtml: p('Aviso 6') })).resolves.toMatchObject({ held: false });
  });

  it('lets the author delete a post and restore it within 30 days', async () => {
    const s = await setUp();
    await confirm(s.ana);
    const saved = await savePost(s.ana.ctx, { bodyHtml: p('Foto do churrasco amanhã!') });
    const deleted = await expectAuditEvent(s.t, { action: 'intranet.post.deleted_by_author', subject: { id: saved.id } },
      () => deleteOwn(s.ana.ctx, { kind: 'publication', id: saved.id }, { expectedVersion: saved.version }));
    expect((await feed(s.bia.ctx, {})).items).toEqual([]);
    await expect(publication(s.bia.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await publication(s.ana.ctx, { id: saved.id })).post).toMatchObject({ deleted: true, mine: true });
    const restored = await restoreOwn(s.ana.ctx, { kind: 'publication', id: saved.id }, { expectedVersion: deleted.version });
    expect((await feed(s.bia.ctx, {})).items.map(card => card.id)).toEqual([saved.id]);
    await deleteOwn(s.ana.ctx, { kind: 'publication', id: saved.id }, { expectedVersion: restored.version });
    s.clock.advance(Duration.hours(31 * 24));
    await expect(restoreOwn(s.ana.ctx, { kind: 'publication', id: saved.id }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'restore_window_passed' } });
  });
});

describe('comments, replies, reactions and mentions', () => {
  async function posted(s: Setting) {
    await confirm(s.ana, s.bia, s.caio);
    return savePost(s.ana.ctx, { bodyHtml: p('Quem topa corrida no parque no sábado?'), mentions: [s.people.bia.personId, s.people.agency.personId] });
  }

  it('takes comments with one level of replies and tells the post\'s author in one batched row', async () => {
    const s = await setUp();
    const post = await posted(s);
    const first = await expectAuditEvent(s.t, { action: 'intranet.comment.posted', subject: { kind: 'intranet_comment' } },
      () => comment(s.bia.ctx, { publicationId: post.id, bodyHtml: p('Eu topo!') }));
    await comment(s.caio.ctx, { publicationId: post.id, bodyHtml: p('Eu também, se for cedo.') });
    const batched = (await myNotifications(s.ana.ctx, {})).items.filter(item => item.type === 'intranet.comments_on_my_post');
    expect(batched).toHaveLength(1);
    expect(batched[0]).toMatchObject({ count: 2, link: `/huvela/feed/${post.id}`, mandatory: false, deliveries: [] });

    const reply = await comment(s.ana.ctx, { publicationId: post.id, parentId: first.id, bodyHtml: p('Combinado, 7h na entrada.') });
    expect((await myNotifications(s.bia.ctx, {})).items.map(item => item.type)).toEqual(expect.arrayContaining(['intranet.reply', 'intranet.mention']));
    await expect(comment(s.bia.ctx, { publicationId: post.id, parentId: reply.id, bodyHtml: p('Ok') }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'one_level_of_replies' } });

    await expect(editComment(s.caio.ctx, { id: first.id, bodyHtml: p('Não') }, { expectedVersion: first.version })).rejects.toMatchObject({ code: 'no_access' });
    await editComment(s.bia.ctx, { id: first.id, bodyHtml: p('Eu topo! Levo água.') }, { expectedVersion: first.version });
    const view = await thread(s.caio.ctx, { publicationId: post.id });
    expect(view.comments.map(item => [item.bodyHtml, item.parentId, item.edited])).toEqual([
      [p('Eu topo! Levo água.'), null, true],
      [p('Eu também, se for cedo.'), null, false],
      [p('Combinado, 7h na entrada.'), first.id, false],
    ]);
    expect(view.canComment).toBe(true);
    await expectImmutable(s.t, intranetCommentRevision);
  });

  it('renders a mention of someone who cannot see the post as plain text and tells nobody', async () => {
    const s = await setUp();
    const post = await posted(s);
    const mentions = (await thread(s.caio.ctx, { publicationId: post.id })).mentions;
    expect(mentions.map(item => [item.person.name, item.chip])).toEqual(expect.arrayContaining([['Bia Torres', true], ['Edu Agência', false]]));
    expect((await myNotifications(s.agency.ctx, {})).items).toEqual([]);
  });

  it('keeps one reaction per person and shows counts and the reader\'s own, never who reacted', async () => {
    const s = await setUp();
    const post = await posted(s);
    await expectAuditEvent(s.t, { action: 'intranet.reaction.set', subject: { kind: 'intranet_publication', id: post.id } },
      () => setReaction(s.bia.ctx, { target: { kind: 'publication', id: post.id }, code: 'like' }));
    await setReaction(s.bia.ctx, { target: { kind: 'publication', id: post.id }, code: 'celebrate' });
    await setReaction(s.caio.ctx, { target: { kind: 'publication', id: post.id }, code: 'celebrate' });
    const card = (await feed(s.ana.ctx, {})).items[0]!;
    expect(card.reactions).toEqual({ counts: { like: 0, celebrate: 2, support: 0, thanks: 0 }, mine: null });
    expect((await thread(s.bia.ctx, { publicationId: post.id })).reactions.mine).toBe('celebrate');
    const removed = await setReaction(s.bia.ctx, { target: { kind: 'publication', id: post.id }, code: null });
    expect(removed).toEqual({ counts: { like: 0, celebrate: 1, support: 0, thanks: 0 }, mine: null });
    // Reactions notify nobody.
    expect((await myNotifications(s.ana.ctx, {})).items.filter(item => item.type?.includes('reaction'))).toEqual([]);
    // The guidelines come first for reactions too.
    await expect(setReaction(s.comms.ctx, { target: { kind: 'publication', id: post.id }, code: 'like' }))
      .rejects.toMatchObject({ details: { rule: 'guidelines_required' } });
    await expect(setReaction(s.agency.ctx, { target: { kind: 'publication', id: post.id }, code: 'like' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('deletes and restores a comment, leaving a tombstone for others', async () => {
    const s = await setUp();
    const post = await posted(s);
    const said = await comment(s.bia.ctx, { publicationId: post.id, bodyHtml: p('Ops, comentei errado.') });
    await deleteOwn(s.bia.ctx, { kind: 'comment', id: said.id }, { expectedVersion: said.version });
    expect((await thread(s.caio.ctx, { publicationId: post.id })).comments[0]).toMatchObject({ state: 'deleted_by_author', bodyHtml: null });
    expect((await thread(s.bia.ctx, { publicationId: post.id })).comments[0]).toMatchObject({ state: 'deleted_by_author', bodyHtml: p('Ops, comentei errado.'), mine: true });
    await restoreOwn(s.bia.ctx, { kind: 'comment', id: said.id });
    expect((await thread(s.caio.ctx, { publicationId: post.id })).comments[0]).toMatchObject({ state: 'visible' });
    expect((await feed(s.ana.ctx, {})).items[0]!.comments).toBe(1);
  });

  it('takes comments on an announcement only when its comments are open', async () => {
    const s = await setUp();
    await confirm(s.ana);
    const issuer = await saveIssuer(s.comms.ctx, { kind: 'legal_entity', referenceId: s.first, name: 'Taruvel Indústria' });
    const base = { issuerId: issuer.id, category: 'general', priority: 'normal' as const, authoritativeLocale: 'pt-br', variants: [{ locale: 'pt-br', title: 'Festa de fim de ano', bodyHtml: p('Dia 18, no galpão.') }] };
    const open = await saveAnnouncement(s.comms.ctx, { ...base, commentsOpen: true });
    await publish(s.comms.ctx, { id: open.id, acknowledged: [...WARNING_CODES] });
    const closed = await saveAnnouncement(s.comms.ctx, base);
    await publish(s.comms.ctx, { id: closed.id, acknowledged: [...WARNING_CODES] });
    await expect(comment(s.ana.ctx, { publicationId: open.id, bodyHtml: p('Oba!') })).resolves.toMatchObject({ held: false });
    await expect(comment(s.ana.ctx, { publicationId: closed.id, bodyHtml: p('Oba!') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'comments_closed' } });
  });

  it('holds a comment the word list matches for a moderator, seen only by its author', async () => {
    const s = await setUp();
    const post = await posted(s);
    const admin = await s.t.asUser({ id: 'user-configure', name: 'configure' }, { permissions: ['huvela.intranet.configure'] });
    await saveWordList(admin.ctx, { terms: ['Palavrão Exemplo'] });
    const held = await comment(s.bia.ctx, { publicationId: post.id, bodyHtml: p('Que palavrao exemplo, hein') });
    expect(held.held).toBe(true);
    expect((await thread(s.caio.ctx, { publicationId: post.id })).comments[0]).toMatchObject({ state: 'held', bodyHtml: null });
    expect((await thread(s.bia.ctx, { publicationId: post.id })).comments[0]).toMatchObject({ state: 'held', bodyHtml: p('Que palavrao exemplo, hein') });
    expect((await myNotifications(s.ana.ctx, {})).items.filter(item => item.type === 'intranet.comments_on_my_post')).toEqual([]);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/intranet/threads/[publicationId]',
  route: threadRoute,
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await testLegalEntities(t, 1);
    const issuer = await saveIssuer(t.ctx, { kind: 'organization', name: 'Grupo' });
    const saved = await saveAnnouncement(t.ctx, { issuerId: issuer.id, category: 'general', priority: 'normal', authoritativeLocale: 'pt-br', variants: [{ locale: 'pt-br', title: 'Aviso', bodyHtml: p('Texto') }], commentsOpen: true });
    return { query: { publicationId: saved.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/intranet/composer',
  route: composerRoute,
  anotherOrganization: response => expect(response.body).toMatchObject({ spaces: [] }),
  arrange: async (t) => {
    await ensureDefaults(t.ctx);
    await testLegalEntities(t, 1);
    return { query: {} };
  },
});
