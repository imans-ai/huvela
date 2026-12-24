/**
 * "For you now": each registered source says what needs the person now; nav merges them into the
 * Home card `nav.for-you-now`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ForYouItem,
  defineForYouSource,
  forYouNow,
  homeCards,
  registerForYouSource,
} from '../../../server/kernel/nav';
import { SOURCE_DEADLINE_MS } from '../../../server/kernel/nav/fan-out';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext } from '../../support';

const unregister: (() => void)[] = [];
function register(...sources: Parameters<typeof defineForYouSource>[0][]): void {
  for (const source of sources) unregister.push(registerForYouSource(defineForYouSource(source)));
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const undo of unregister.splice(0)) undo();
});

const item = (title: string, due?: string): ForYouItem => ({
  title,
  href: `/huvela/${title.toLowerCase().replaceAll(' ', '-')}`,
  ...(due === undefined ? {} : { due: LocalDate.parse(due) }),
});

describe('nav.forYouNow', () => {
  it('is empty, and Home shows no block, when no source has anything to say', async () => {
    const t = await createTestContext();
    register({ key: 'inbox.waiting', items: () => [] });
    expect(await forYouNow(t.ctx)).toBeNull();
    expect((await homeCards(t.ctx, {})).cards.map(card => card.id)).not.toContain('nav.for-you-now');
  });

  it('merges the sources: dated items first by due date, three from each source, five in all', async () => {
    const t = await createTestContext();
    register(
      { key: 'inbox.waiting', order: 10, items: () => [item('Approve vacation', '2026-11-20'), item('Read memo'), item('Sign policy', '2026-11-25'), item('Fourth', '2026-11-01')] },
      { key: 'timeclock.corrections', order: 20, items: async () => [item('Confirm punch', '2026-11-18'), item('Review timesheet')] },
    );
    const view = await forYouNow(t.ctx);
    expect(view?.incomplete).toBe(false);
    expect(view?.items.map(found => found.title)).toEqual(['Confirm punch', 'Approve vacation', 'Sign policy', 'Read memo', 'Review timesheet']);
    expect(view?.items[0]).toEqual({ source: 'timeclock.corrections', title: 'Confirm punch', href: '/huvela/confirm-punch', due: '2026-11-18' });
    expect(view?.items[3]?.due).toBeNull();
  });

  it('skips a source whose Permission the viewer lacks', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    const guarded = vi.fn(() => [item('Hidden')]);
    register(
      { key: 'settings.checklist', permission: 'huvela.settings.view', items: guarded },
      { key: 'inbox.waiting', items: () => [item('Visible')] },
    );
    expect((await forYouNow(t.ctx))?.items.map(found => found.title)).toEqual(['Visible']);
    expect(guarded).not.toHaveBeenCalled();
  });

  it('keeps going when a source fails or is slow, and says the list may be incomplete', async () => {
    const t = await createTestContext();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    register(
      {
        key: 'inbox.waiting',
        order: 10,
        items: () => {
          throw new Error('boom');
        },
      },
      { key: 'tasks.mine', order: 20, items: () => new Promise<ForYouItem[]>(() => undefined) },
      { key: 'approvals.waiting', order: 30, items: () => [item('Approve vacation')] },
    );
    vi.useFakeTimers();
    const pending = forYouNow(t.ctx);
    await vi.advanceTimersByTimeAsync(SOURCE_DEADLINE_MS + 1);
    const view = await pending;
    expect(view?.incomplete).toBe(true);
    expect(view?.items.map(found => found.title)).toEqual(['Approve vacation']);
  });

  it('shows the block, saying it is incomplete, when the only source answered something malformed', async () => {
    const t = await createTestContext();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    register({ key: 'inbox.waiting', items: () => [{ title: 'Elsewhere', href: 'https://example.test' }] });
    expect(await forYouNow(t.ctx)).toEqual({ items: [], incomplete: true });
  });

  it('accepts a title that is a key of the owning module\'s locale file', async () => {
    const t = await createTestContext();
    register({ key: 'inbox.waiting', items: () => [{ title: { key: 'huvela.inbox.for_you.waiting', params: { count: 2 } }, href: '/huvela/inbox' }] });
    expect((await forYouNow(t.ctx))?.items[0]?.title).toEqual({ key: 'huvela.inbox.for_you.waiting', params: { count: 2 } });
  });

  it('refuses a source key registered twice and one that does not name its module', () => {
    const source = defineForYouSource({ key: 'inbox.waiting', items: () => [] });
    unregister.push(registerForYouSource(source));
    expect(() => registerForYouSource(source)).not.toThrow();
    expect(() => registerForYouSource(defineForYouSource({ key: 'inbox.waiting', order: 1, items: () => [] }))).toThrow(/inbox\.waiting/);
    expect(() => defineForYouSource({ key: 'waiting', items: () => [] })).toThrow(/<module>\.<snake_case>/);
  });
});

describe('the Home card nav.for-you-now', () => {
  it('follows the welcome card and carries the merged items, asking the sources once', async () => {
    const t = await createTestContext();
    const items = vi.fn(() => [item('Approve vacation', '2026-11-20'), { title: { key: 'huvela.x.y' }, href: '/huvela/x' }]);
    register({ key: 'inbox.waiting', items });
    const { cards } = await homeCards(t.ctx, {});
    expect(cards.map(card => card.id).slice(0, 2)).toEqual(['nav.welcome', 'nav.for-you-now']);
    expect(cards[1]?.data).toEqual({
      incomplete: false,
      items: [
        { source: 'inbox.waiting', title: 'Approve vacation', href: '/huvela/approve-vacation', due: '2026-11-20' },
        { source: 'inbox.waiting', title: { key: 'huvela.x.y' }, href: '/huvela/x', due: null },
      ],
    });
    expect(items).toHaveBeenCalledTimes(1);
  });
});
