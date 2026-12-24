/**
 * The Home query of the `nav` kernel module: which Home cards the viewer gets. Each module
 * registers its cards' rules from its composition file; the query returns the cards whose rules
 * pass, in order, with the data each card shows.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineHomeCard, homeCards, registerHomeCard } from '../../../server/kernel/nav';
import homeRoute from '../../../server/api/huvela/ui/nav/home.get';
import { markDemoOrganization } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, describeAccessCases } from '../../support';

const unregister: (() => void)[] = [];
function register(...cards: Parameters<typeof registerHomeCard>[0][]): void {
  for (const card of cards) unregister.push(registerHomeCard(card));
}
afterEach(() => {
  for (const undo of unregister.splice(0)) undo();
});

const ids = (view: Awaited<ReturnType<typeof homeCards>>) => view.cards.map(card => card.id);

describe('the Home query', () => {
  it('always opens with the welcome card, naming the viewer and their Organization', async () => {
    const t = await createTestContext({ organization: { name: 'Oficina Pinhal' }, user: { name: 'Rita Prado' } });
    const view = await homeCards(t.ctx, {});
    expect(view.cards[0]).toEqual({
      id: 'nav.welcome',
      data: { name: 'Oficina Pinhal', viewerName: 'Rita Prado', demo: false },
    });
  });

  it('names the demo group on a demonstration Organization and says the data is fictional', async () => {
    const t = await createTestContext({ organization: { name: 'Acme Ltda' }, user: { name: 'Rita Prado' } });
    await markDemoOrganization(t.ctx, { anchor: LocalDate.parse('2026-11-14'), groupName: 'Grupo Exemplo', storyVersion: 1 });
    expect((await homeCards(t.ctx, {})).cards[0]).toEqual({
      id: 'nav.welcome',
      data: { name: 'Grupo Exemplo', viewerName: 'Rita Prado', demo: true },
    });
  });

  it('leaves out a card whose visibility rule fails', async () => {
    const t = await createTestContext();
    register(
      defineHomeCard({ id: 'tasks.mine', visible: () => true }),
      defineHomeCard({ id: 'approvals.waiting', visible: async () => false }),
    );
    expect(ids(await homeCards(t.ctx, {}))).toEqual(['nav.welcome', 'tasks.mine']);
  });

  it('leaves out a card whose Permission the viewer lacks', async () => {
    const t = await createTestContext({ permissions: ['huvela.team.use'] });
    register(
      defineHomeCard({ id: 'team.absences', permission: 'huvela.team.use' }),
      defineHomeCard({ id: 'settings.checklist', permission: 'huvela.settings.view' }),
    );
    expect(ids(await homeCards(t.ctx, {}))).toEqual(['nav.welcome', 'team.absences']);
  });

  it('runs the rule inside the query with the viewer\'s context and returns the card\'s data', async () => {
    const t = await createTestContext({ organization: { id: 'org-rules' } });
    register(defineHomeCard({
      id: 'tasks.mine',
      visible: ctx => ctx.organization.id === 'org-rules',
      data: async ctx => ({ open: 3, organization: ctx.organization.id }),
    }));
    expect((await homeCards(t.ctx, {})).cards[1]).toEqual({ id: 'tasks.mine', data: { open: 3, organization: 'org-rules' } });
    const other = await t.otherOrganization();
    expect(ids(await homeCards(other.ctx, {}))).toEqual(['nav.welcome']);
  });

  it('orders cards by their order, then by registration', async () => {
    const t = await createTestContext();
    register(
      defineHomeCard({ id: 'b.later' }),
      defineHomeCard({ id: 'c.first', order: 10 }),
      defineHomeCard({ id: 'a.second', order: 20 }),
      defineHomeCard({ id: 'd.last' }),
    );
    expect(ids(await homeCards(t.ctx, {}))).toEqual(['nav.welcome', 'c.first', 'a.second', 'b.later', 'd.last']);
  });

  it('refuses a card id registered twice and an id that does not name its module', () => {
    const card = defineHomeCard({ id: 'tasks.mine' });
    register(card);
    expect(() => registerHomeCard(card)).not.toThrow();
    expect(() => registerHomeCard(defineHomeCard({ id: 'tasks.mine', order: 1 }))).toThrow(/tasks\.mine/);
    expect(() => defineHomeCard({ id: 'mine' })).toThrow(/<module>\.<card>/);
    expect(() => registerHomeCard(defineHomeCard({ id: 'nav.welcome' }))).toThrow(/nav\.welcome/);
  });
});

describe('GET /api/huvela/ui/nav/home', () => {
  it('answers the viewer\'s cards', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'], organization: { name: 'Oficina Pinhal' } });
    register(defineHomeCard({ id: 'settings.checklist', permission: 'huvela.settings.view' }));
    const response = await t.request(homeRoute);
    expect(response.status).toBe(200);
    expect((response.body as { cards: unknown[] }).cards[0]).toMatchObject({ id: 'nav.welcome', data: { name: 'Oficina Pinhal' } });
    // Modules' own cards under huvela.self.use (the Inbox's) may follow; the one needing another Permission does not.
    expect((response.body as { cards: { id: string }[] }).cards.map(card => card.id)).not.toContain('settings.checklist');
  });
});

let arrangedOrganization = '';
describeAccessCases({
  name: 'GET /api/huvela/ui/nav/home',
  route: homeRoute,
  arrange: async (t) => {
    arrangedOrganization = t.ctx.organization.name;
    return {};
  },
  // Home is the viewer's own: another Organization gets its own welcome, never this one's.
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    const [welcome] = (response.body as { cards: { data: { name: string } }[] }).cards;
    expect(welcome?.data.name).not.toBe(arrangedOrganization);
  },
});
