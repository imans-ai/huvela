/**
 * The `feed` group of the intranet through its entry point: the decided order (pins first, three
 * per Space, then newest first by publication instant and id), keyset paging that never repeats or
 * skips an item, the tabs All, Official and My Spaces, the Space and kind filters, and the Home
 * cards.
 */
import { describe, expect, it } from 'vitest';
import {
  FEED_PAGE_SIZE, announcementDraft, feed, importantCard, latestOfficial, pin, publish, recordFeedEntry, registerFeedEntryKind, saveAnnouncement, saveIssuer, saveSpace, submitForReview, withdrawFeedEntry,
} from '../../../server/areas/intranet';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, manualClock } from '../../../server/kernel/time';
import { homeCards } from '../../../server/kernel/nav';
import { newId } from '../../../server/kernel/ids';
import { MANAUS, announcement, world } from './world';

const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const minutes = (count: number) => Duration.of({ minutes: count });

async function newsroom() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  const plant = await saveSpace(w.comms.ctx, { name: 'Fábrica Manaus', audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] } });
  const post = async (title: string, options: { spaceId?: string; priority?: 'normal' | 'important' } = {}) => {
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: entity.id, ...(options.spaceId ? { spaceId: options.spaceId as never } : {}), ...announcement({ title, priority: options.priority }), audience: null });
    if (options.priority === 'important') {
      await submitForReview(w.comms.ctx, { id: saved.id });
      const caseId = (await announcementDraft(w.comms.ctx, { id: saved.id })).review!.caseId;
      await decideCase(w.reviewer.ctx, { caseId, outcome: 'approved' }, { expectedVersion: (await caseState(w.reviewer.ctx, { caseId }))!.version });
    }
    const published = await publish(w.comms.ctx, { id: saved.id, acknowledged: ['collision'] });
    clock.advance(minutes(1));
    return published;
  };
  return { ...w, clock, entity, plant, post };
}

describe('the order of the feed', () => {
  it('renders a source once and keeps a tombstone against late delivery', async () => {
    const w = await newsroom();
    const reference = newId();
    const unregister = registerFeedEntryKind({
      kind: 'test.notice',
      async render(_ctx, refs) { return refs.map(id => ({ id, title: 'From the source' })); },
    });
    try {
      const entry = { kind: 'test.notice', reference, sourceRevision: 1, publishedAt: MONDAY };
      const ana = await w.user('ana');
      await recordFeedEntry(w.t.ctx, entry);
      await recordFeedEntry(w.t.ctx, entry);
      expect((await feed(ana.ctx, {})).entries.map(({ title }) => title)).toEqual(['From the source']);
      await withdrawFeedEntry(w.t.ctx, { ...entry, sourceRevision: 2 });
      await recordFeedEntry(w.t.ctx, entry);
      expect((await feed(ana.ctx, {})).entries).toEqual([]);
    }
    finally {
      unregister();
    }
  });
  it('shows active pins first, then everything newest first, across the reader’s Spaces', async () => {
    const w = await newsroom();
    await w.post('Primeiro');
    const plantNews = await w.post('Da fábrica', { spaceId: w.plant.id });
    const pinned = await w.post('Fixado', { priority: 'important' });
    await w.post('Último');
    await pin(w.comms.ctx, { id: pinned.id, until: Instant.plus(MONDAY, Duration.hours(48)) });
    const ana = await w.user('ana');
    const page = await feed(ana.ctx, {});
    expect(page.confirmations).toEqual([]);
    expect(page.pins.map(card => card.title)).toEqual(['Fixado']);
    expect(page.items.map(card => card.title)).toEqual(['Último', 'Da fábrica', 'Primeiro']);
    expect(page.next).toBeNull();
    expect(page.spaces.map(item => item.name)).toEqual(['Company Space', 'Fábrica Manaus']);
    // My Spaces leaves the Company Space out; a Space filter keeps one Space.
    expect((await feed(ana.ctx, { tab: 'spaces' })).items.map(card => card.id)).toEqual([plantNews.id]);
    expect((await feed(ana.ctx, { spaceId: w.plant.id })).items.map(card => card.id)).toEqual([plantNews.id]);
    // The Official list keeps no pins apart: it lists announcements newest first.
    expect((await feed(ana.ctx, { tab: 'official' })).items.map(card => card.title)).toEqual(['Último', 'Fixado', 'Da fábrica', 'Primeiro']);
    expect((await feed(ana.ctx, { kind: 'post' })).items).toEqual([]);
    const bia = await w.user('bia');
    await expect(feed(bia.ctx, { spaceId: w.plant.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('pages with a cursor, never repeating or skipping an item', async () => {
    const w = await newsroom();
    const titles: string[] = [];
    for (let index = 0; index < FEED_PAGE_SIZE + 5; index += 1) {
      const title = `Aviso ${String(index).padStart(2, '0')}`;
      await w.post(title);
      titles.push(title);
    }
    const ana = await w.user('ana');
    const first = await feed(ana.ctx, {});
    expect(first.items).toHaveLength(FEED_PAGE_SIZE);
    expect(first.next).not.toBeNull();
    const second = await feed(ana.ctx, { cursor: first.next });
    expect(second.next).toBeNull();
    expect([...first.items, ...second.items].map(card => card.title)).toEqual([...titles].reverse());
    await expect(feed(ana.ctx, { cursor: 'not-a-cursor' })).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('Home', () => {
  it('shows the important banner and the latest official announcements', async () => {
    const w = await newsroom();
    await w.post('Comum');
    await w.post('Importante', { priority: 'important' });
    const ana = await w.user('ana');
    expect((await importantCard(ana.ctx, {})).items.map(card => card.title)).toEqual(['Importante']);
    expect((await latestOfficial(ana.ctx, {})).items.map(card => card.title)).toEqual(['Importante', 'Comum']);
    const cards = (await homeCards(ana.ctx, {})).cards.map(card => card.id);
    expect(cards).toEqual(expect.arrayContaining(['intranet.important', 'intranet.latest-official']));
    const caio = await w.user('caio');
    expect((await homeCards(caio.ctx, {})).cards.map(card => card.id)).toContain('intranet.latest-official');
    expect((await homeCards(caio.ctx, {})).cards.map(card => card.id)).toContain('intranet.important');
  });
});
