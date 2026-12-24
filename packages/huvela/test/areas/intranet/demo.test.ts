/**
 * The intranet's share of the demo story: the Spaces and thirteen announcements over the year from
 * three Issuers and the coordinator's, the pinned safety rule with its warning about the agency's
 * external workers, one in review, one scheduled, one expired in the Official archive, one in two
 * languages and one revised; loaded with the cast people port.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { announcementDraft, checkPublication, event, eventsCalendar, feed, library, libraryItem, spaces } from '../../../server/areas/intranet';
import { intranetPublication } from '../../../server/areas/intranet/publications/schema';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { search } from '../../../server/kernel/nav';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, grantFor } from '../../support';

const cleanups: (() => void)[] = [];
beforeAll(() => {
  for (const { module, defaults } of moduleDefaults) cleanups.push(registerDefaults(module, defaults));
  cleanups.push(registerProcessingDeclarations(privacyDeclarations));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

describe('the demo', () => {
  it('seeds the Spaces and the announcements of the story through the entry points', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    // The intranet's seed and every seed it depends on, transitively.
    const wanted = new Set<string>(['intranet', 'services']);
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

    const rows = await t.db.select().from(intranetPublication);
    // The Read Confirmation's two announcements are its own demo's (`announcements-demo.test.ts`).
    const confirming = new Set([s.id('intranet:announcement:regras-linha'), s.id('intranet:announcement:bloqueio')]);
    // Posts are the Mural's (`interactions-demo.test.ts`).
    const mine = rows.filter(row => row.organizationId === t.organization.id && row.kind === 'announcement' && !confirming.has(row.id));
    expect(mine).toHaveLength(15);
    expect(new Set(mine.map(row => row.issuerId)).size).toBe(4);
    expect(mine.map(row => row.lifecycle).sort()).toEqual([...Array(13).fill('published'), 'in_review', 'scheduled'].sort());
    expect(mine.filter(row => row.pinnedUntil !== null)).toHaveLength(1);

    // The employee persona, linked to the plant operator by the access demo.
    const operator = await t.asUser({ id: 'demo-persona:employee', name: 'Operador' }, { permissions: ['huvela.intranet.view', 'huvela.self.use'] });
    const readerHost = { session: operator.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const reader = createContext({ host: readerHost, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const calendar = await eventsCalendar(reader, { from: s.date({ days: 0 }), to: s.date({ days: 35 }), layers: ['intranet.events'] });
    const party = calendar.items.find(item => item.title === 'Encontro de fim de ano');
    expect(party).toBeDefined();
    const partyRow = rows.find(row => row.id === party?.id);
    expect(await event(reader, { id: partyRow!.id })).toMatchObject({ myResponse: 'waitlisted', capacity: 1 });
    expect(calendar.items.some(item => item.title === 'Conversa sobre prevenção')).toBe(true);
    expect((await spaces(reader, {})).items.map(item => item.name)).toEqual(expect.arrayContaining(['Company Space', 'Fábrica Manaus', 'Produção']));
    expect((await library(reader, {})).folders.map(folder => folder.name)).toEqual(expect.arrayContaining(['Pessoas', 'Segurança', 'Finanças', 'Marca']));
    expect((await libraryItem(reader, { id: s.id('intranet:library:item:seguranca-0') })).current).toMatchObject({ number: 2, changeNote: 'Atualizamos os campos da inspeção.' });
    expect((await library(reader, { tab: 'articles', locale: 'pt-br' })).articles).toContainEqual(expect.objectContaining({ key: 'vacation', href: '/huvela/me/help/vacation' }));
    expect((await search(reader, { text: 'seguranca' })).groups.map(group => group.key)).toContain('intranet.library_items');
    expect((await search(reader, { text: 'ferias' })).groups.map(group => group.key)).toContain('services.articles');
    const page = await feed(reader, {});
    expect(page.pins.map(card => card.title)).toEqual(['Uso obrigatório de protetor auricular na linha 3']);
    expect(page.items.length).toBeGreaterThan(3);
    expect((await feed(reader, { tab: 'official' })).items.some(card => card.archived)).toBe(true);

    const safety = s.id('intranet:announcement:protetor-auricular');
    const admin = await t.asUser({ id: 'demo-admin', name: 'Admin' }, { permissions: 'all' });
    const adminHost = { session: admin.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const editor = createContext({ host: adminHost, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await grantFor(t, admin, { capabilities: ['huvela.intranet.announce'] });
    expect((await checkPublication(editor, { id: safety })).warnings.map(warning => warning.code)).toContain('outside_space');
    expect(await announcementDraft(editor, { id: s.id('intranet:announcement:sistemas') })).toMatchObject({ currentNumber: 2, publishedNumber: 2 });
    expect(await announcementDraft(editor, { id: s.id('intranet:announcement:visita-familias') })).toMatchObject({ showsChildren: true, approved: true, publishedNumber: 1 });
  }, 300_000);
});
