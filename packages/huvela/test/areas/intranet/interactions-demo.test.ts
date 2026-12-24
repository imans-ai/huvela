/**
 * The Mural's and moderation's share of the demo story: a lively Mural with comments, reactions,
 * the leaver's old post with initials and a mention of someone outside the Mural as plain text; a
 * moderation case with an appeal waiting, a dismissed report, a comment held by the word list, an
 * ended Publishing Restriction, and a persona who never confirmed the Community Guidelines; loaded
 * with the cast people port through the entry points.
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feed, guidelines, moderationCase, moderationQueue, publication, thread } from '../../../server/areas/intranet';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { PERSONA_USER_PREFIX } from '../../../server/kernel/access';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext } from '../../support';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  for (const { module, defaults } of moduleDefaults) cleanups.push(registerDefaults(module, defaults));
  cleanups.push(registerProcessingDeclarations(privacyDeclarations));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

describe('the Mural and moderation in the demo', () => {
  it('seeds the posts, the threads and the moderation queue through the entry points', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const wanted = new Set<string>(['intranet']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const loaded = await loadDemo(ctx, { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');
    const s = bindStory(story, { organizationId: t.organization.id, anchor: (loaded as { anchor: never }).anchor });

    const as = async (code: 'employee' | 'administrator' | 'hr_generalist', permissions: PermissionCode[]) => {
      const user = await t.asUser({ id: `${PERSONA_USER_PREFIX}${code}`, name: code }, { permissions });
      const userHost = { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
      return createContext({ host: userHost, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    };
    const reader = await as('employee', ['huvela.intranet.view', 'huvela.intranet.post']);
    const posts = [];
    let page = await feed(reader, {});
    posts.push(...page.items.filter(card => card.kind === 'post'));
    while (page.next) {
      page = await feed(reader, { cursor: page.next });
      posts.push(...page.items.filter(card => card.kind === 'post'));
    }
    expect(posts.length).toBeGreaterThanOrEqual(14);
    expect(posts.some(card => card.comments > 0)).toBe(true);
    expect(posts.some(card => Object.values(card.reactions.counts).reduce((a, b) => a + b, 0) >= 3)).toBe(true);

    // The leaver's post shows initials; the agency's guard is mentioned as plain text.
    const old = await publication(reader, { id: s.id('intranet:post:saida-vinicius') });
    expect(old.byline?.standing).toBe('former');
    const badge = await thread(reader, { publicationId: s.id('intranet:post:cracha') });
    expect(badge.mentions.map(item => item.chip)).toEqual([false]);
    // One comment deleted by its author.
    const lunch = await thread(reader, { publicationId: s.id('intranet:post:almoco') });
    expect(lunch.comments.map(item => item.state)).toContain('deleted_by_author');
    // The removed post is gone for readers.
    await expect(publication(reader, { id: s.id('intranet:post:ofensa') })).rejects.toMatchObject({ code: 'not_found' });

    const moderator = await as('administrator', ['huvela.intranet.view', 'huvela.intranet.moderate']);
    const landing = await feed(moderator, {});
    expect(landing.items).toContainEqual(expect.objectContaining({ id: s.id('intranet:post:troca-de-livros'), comments: 1 }));
    expect(landing.items).toContainEqual(expect.objectContaining({ id: s.id('intranet:post:curitiba'), attachments: expect.arrayContaining([expect.objectContaining({ altText: 'Desenho de caminhões carregados na doca' })]) }));
    expect(landing.items.some(card => card.kind === 'announcement')).toBe(true);
    const queue = await moderationQueue(moderator, {});
    expect(queue.items).toContainEqual(expect.objectContaining({ target: expect.objectContaining({ kind: 'attachment' }), heldBy: 'immediate', urgent: true }));
    const announcement = await publication(reader, { id: s.id('intranet:announcement:semestre') });
    expect(announcement.attachments.map(file => file.altText)).toEqual(['Ilustração de uma empilhadeira']);
    expect(queue.items.map(item => [item.state, item.heldBy])).toEqual(expect.arrayContaining([['appealed', 'threshold'], ['open', 'word_list']]));
    expect(queue.restrictions.map(item => item.state)).toContain('ended');
    expect((await moderationQueue(moderator, { view: 'decided' })).items.map(item => item.outcome)).toContain('dismiss');
    const appealed = queue.items.find(item => item.state === 'appealed')!;
    // The administrator removed it, so another moderator decides the appeal.
    expect((await moderationCase(moderator, { id: appealed.id })).blocked).toBe('appeal_decider_excluded');

    const hr = await as('hr_generalist', ['huvela.intranet.view']);
    expect((await guidelines(hr, {})).confirmed).toBe(false);
  }, 300_000);
});
