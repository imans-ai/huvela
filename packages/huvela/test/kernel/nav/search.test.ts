/**
 * Search across Huvela: every registered source asked at once, each under its own visibility,
 * results grouped by source and capped, a source that fails or is slow reported as unavailable.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import searchRoute from '../../../server/api/huvela/ui/nav/search.get';
import {
  type SearchHit,
  defineSearchSource,
  registerSearchSource,
  search,
} from '../../../server/kernel/nav';
import { SOURCE_DEADLINE_MS } from '../../../server/kernel/nav/fan-out';
import { createTestContext, describeAccessCases } from '../../support';

const unregister: (() => void)[] = [];
function register(...sources: Parameters<typeof defineSearchSource>[0][]): void {
  for (const source of sources) unregister.push(registerSearchSource(defineSearchSource(source)));
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const undo of unregister.splice(0)) undo();
});

const hit = (title: string, kind = 'article'): SearchHit => ({ title, href: `/huvela/me/services/${title.toLowerCase().replaceAll(' ', '-')}`, kind });
const hits = (count: number, prefix = 'Hit'): SearchHit[] => Array.from({ length: count }, (_, index) => hit(`${prefix} ${index + 1}`));
const titlesOf = (group: { state: string; hits?: readonly SearchHit[] } | undefined) => (group?.state === 'found' ? (group.hits ?? []).map(found => found.title) : null);

describe('nav.search', () => {
  it('groups results by source in source order and caps each group at five', async () => {
    const t = await createTestContext();
    register(
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', order: 20, search: () => hits(8, 'Person') },
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', order: 10, search: () => [hit('Vacation request')] },
    );
    const view = await search(t.ctx, { text: 'vacation' });
    expect(view.text).toBe('vacation');
    expect(view.groups.map(group => group.key)).toEqual(['fixture.articles', 'directory.people']);
    const [articles, people] = view.groups;
    expect(articles).toMatchObject({ state: 'found', labelKey: 'huvela.services.search.articles', more: false, hits: [{ title: 'Vacation request', kind: 'article' }] });
    expect(people).toMatchObject({ state: 'found', more: true });
    expect(titlesOf(people)).toEqual(['Person 1', 'Person 2', 'Person 3', 'Person 4', 'Person 5']);
  });

  it('shows twenty hits when the search is narrowed to one group, and only that group is asked', async () => {
    const t = await createTestContext();
    const other = vi.fn(() => hits(1));
    register(
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', search: () => hits(30, 'Person') },
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', search: other },
    );
    const view = await search(t.ctx, { text: 'person', groups: ['directory.people', 'unknown.key'] });
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0]).toMatchObject({ key: 'directory.people', state: 'found', more: true });
    expect(titlesOf(view.groups[0])).toHaveLength(20);
    expect(other).not.toHaveBeenCalled();
  });

  it('gives each source the folded text, and a source with nothing has no group', async () => {
    const t = await createTestContext();
    const seen: unknown[] = [];
    register({
      key: 'fixture.articles',
      labelKey: 'huvela.services.search.articles',
      search: (_ctx, request) => {
        seen.push(request);
        return [];
      },
    });
    const view = await search(t.ctx, { text: '  Férias  ' });
    expect(seen).toMatchObject([{ text: 'Férias', folded: 'ferias' }]);
    expect(view.groups).toEqual([]);
  });

  it('asks nothing for text shorter than two characters', async () => {
    const t = await createTestContext();
    const source = vi.fn(() => hits(1));
    register({ key: 'fixture.articles', labelKey: 'huvela.services.search.articles', search: source });
    expect((await search(t.ctx, { text: ' a ' })).groups).toEqual([]);
    expect((await search(t.ctx, { text: '' })).groups).toEqual([]);
    expect(source).not.toHaveBeenCalled();
  });

  it('leaves each source its own visibility: a fake source filtering by viewer shows each viewer their own', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const rita = await t.asUser({ id: 'viewer-rita' }, { permissions: 'all' });
    const caio = await t.asUser({ id: 'viewer-caio' }, { permissions: 'all' });
    const nobody = await t.asUser({ id: 'viewer-nobody' }, { permissions: 'all' });
    const records = [
      { title: 'Rita complaint', owner: 'viewer-rita' },
      { title: 'Caio complaint', owner: 'viewer-caio' },
    ];
    register({
      key: 'services.requests',
      labelKey: 'huvela.services.search.requests',
      search: (ctx, { folded }) => records
        .filter(record => ctx.actor.kind === 'user' && ctx.actor.userId === record.owner && record.title.toLowerCase().includes(folded))
        .map(record => hit(record.title, 'request')),
    });
    const titles = async (viewer: typeof rita) => titlesOf((await search(viewer.ctx, { text: 'complaint' })).groups[0]);
    expect(await titles(rita)).toEqual(['Rita complaint']);
    expect(await titles(caio)).toEqual(['Caio complaint']);
    expect(await titles(nobody)).toBeNull();
  });

  it('does not ask a source whose Permission the viewer lacks', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    const guarded = vi.fn(() => hits(1));
    register(
      { key: 'settings.pages', labelKey: 'huvela.settings.search.pages', permission: 'huvela.settings.view', search: guarded },
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', search: () => hits(1) },
    );
    expect((await search(t.ctx, { text: 'hit' })).groups.map(group => group.key)).toEqual(['fixture.articles']);
    expect(guarded).not.toHaveBeenCalled();
  });

  it('reports a failing source as unavailable, not as empty, and still answers the others', async () => {
    const t = await createTestContext();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    register(
      {
        key: 'directory.people',
        labelKey: 'huvela.directory.search.people',
        order: 10,
        search: () => {
          throw new Error('database is down');
        },
      },
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', order: 20, search: async () => [hit('Vacation request')] },
    );
    const view = await search(t.ctx, { text: 'vacation' });
    expect(view.groups).toEqual([
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', state: 'unavailable' },
      expect.objectContaining({ key: 'fixture.articles', state: 'found' }),
    ]);
  });

  it('reports a source that answers something malformed as unavailable', async () => {
    const t = await createTestContext();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    register(
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', search: () => [{ title: 'Elsewhere', href: 'https://example.test', kind: 'article' }] },
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', search: () => [{ title: 'Odd', href: '/huvela/x', kind: 'Not Snake' }] },
    );
    const view = await search(t.ctx, { text: 'odd' });
    expect(view.groups.map(group => group.state)).toEqual(['unavailable', 'unavailable']);
  });

  it('reports a source that has not answered by the deadline as unavailable, without holding up the others', async () => {
    const t = await createTestContext();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    register(
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', order: 10, search: () => new Promise<SearchHit[]>(() => undefined) },
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', order: 20, search: () => [hit('Vacation request')] },
    );
    vi.useFakeTimers();
    const pending = search(t.ctx, { text: 'vacation' });
    await vi.advanceTimersByTimeAsync(SOURCE_DEADLINE_MS + 1);
    const view = await pending;
    expect(view.groups.map(group => [group.key, group.state])).toEqual([['directory.people', 'unavailable'], ['fixture.articles', 'found']]);
  });

  it('asks the sources in parallel', async () => {
    const t = await createTestContext();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    register(
      {
        key: 'directory.people',
        labelKey: 'huvela.directory.search.people',
        search: async () => {
          order.push('first started');
          await gate;
          return hits(1);
        },
      },
      {
        key: 'fixture.articles',
        labelKey: 'huvela.services.search.articles',
        search: () => {
          order.push('second started');
          release();
          return hits(1);
        },
      },
    );
    const view = await search(t.ctx, { text: 'hit' });
    expect(order).toEqual(['first started', 'second started']);
    expect(view.groups).toHaveLength(2);
  });

  it('cuts very long text', async () => {
    const t = await createTestContext();
    expect((await search(t.ctx, { text: 'x'.repeat(500) })).text).toHaveLength(100);
  });

  it('refuses a source key registered twice and a key that does not name its module', () => {
    const source = defineSearchSource({ key: 'fixture.articles', labelKey: 'k', search: () => [] });
    unregister.push(registerSearchSource(source));
    expect(() => registerSearchSource(source)).not.toThrow();
    expect(() => registerSearchSource(defineSearchSource({ key: 'fixture.articles', labelKey: 'other', search: () => [] }))).toThrow(/fixture\.articles/);
    expect(() => defineSearchSource({ key: 'articles', labelKey: 'k', search: () => [] })).toThrow(/<module>\.<snake_case>/);
  });
});

describe('GET /api/huvela/ui/nav/search', () => {
  it('answers the grouped results for the text and groups in the query string', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    register(
      { key: 'fixture.articles', labelKey: 'huvela.services.search.articles', search: () => hits(2) },
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', search: () => hits(2) },
    );
    const all = await t.request<{ text: string; groups: { key: string }[] }>(searchRoute, { query: { text: 'hit' } });
    expect(all.status).toBe(200);
    expect(all.body.groups.map(group => group.key)).toEqual(['fixture.articles', 'directory.people']);
    const one = await t.request<{ groups: { key: string }[] }>(searchRoute, { query: { text: 'hit', groups: 'directory.people' } });
    expect(one.body.groups.map(group => group.key)).toEqual(['directory.people']);
    const none = await t.request<{ groups: unknown[] }>(searchRoute, { query: {} });
    expect(none.body.groups).toEqual([]);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/nav/search',
  route: searchRoute,
  arrange: async () => ({ query: { text: 'anything' } }),
  // Search is the viewer's own: every source decides what the viewer sees.
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
  },
});
