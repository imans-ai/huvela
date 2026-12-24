/**
 * Composition registration of operation group `feed` of the `intranet` area: the Home cards
 * "Important" (the banner) and "Latest official", each shown only to a reader the visibility rule
 * gives something. Home stays one small request: a card holds three items at most, each with what
 * its line shows. Run at boot by `server/composition/intranet.ts`, in the group order.
 */
import { type PublicationCard, hasSpaces, importantCard, latestOfficial, recordFeedEntry, registerFeedEntryKind, registerFeedHighlights, withdrawFeedEntry } from '../../areas/intranet';
import { celebrationEventSource, forFeed, recognitionPublished, recognitionWithdrawn } from '../../areas/recognition';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { subscribe } from '../../kernel/outbox';
import { TimeZone, today } from '../../kernel/time';

const line = (card: PublicationCard) => ({
  id: card.id,
  title: card.title,
  issuer: card.issuer?.name ?? null,
  priority: card.priority,
  pinned: card.pinned,
  publishedAt: card.publishedAt,
});

export function register(): void {
  const kind = 'recognition.recognition';
  registerFeedEntryKind({
    kind,
    async render(ctx, ids) {
      return (await forFeed(ctx, { ids })).items.map(item => ({
        id: item.id, title: item.recipients.map(person => person.name).filter(Boolean).join(', '),
        summary: item.message ?? '', href: '/huvela/recognition',
      }));
    },
  });
  subscribe(recognitionPublished, { name: 'intranet.recognitionPublished', async handle(ctx, event) {
    await recordFeedEntry(ctx, { kind, reference: event.data.recognitionId, sourceRevision: 1, publishedAt: event.occurredAt });
  } });
  subscribe(recognitionWithdrawn, { name: 'intranet.recognitionWithdrawn', async handle(ctx, event) {
    await withdrawFeedEntry(ctx, { kind, reference: event.data.recognitionId, sourceRevision: 2, publishedAt: event.occurredAt, withdrawnAt: event.occurredAt });
  } });
  // Celebrations are computed by recognition, so opt-out takes effect immediately and birth dates
  // and names never enter the projection table.
  registerFeedHighlights(celebrationEventSource.key, async (ctx) => {
    const day = today(ctx.clock, TimeZone.utc);
    return (await celebrationEventSource.entries(ctx, { from: day, to: day })).map(item => ({
      id: item.id, title: item.name ?? '', date: item.date, labelKey: `huvela.intranet.events.celebrations.${item.kind}`,
    }));
  });
  registerHomeCard(defineHomeCard({
    id: 'intranet.important',
    order: 15,
    permission: 'huvela.intranet.view',
    visible: async ctx => (await importantCard(ctx, {})).items.length > 0,
    data: async ctx => ({ items: (await importantCard(ctx, {})).items.map(line) }),
  }));
  registerHomeCard(defineHomeCard({
    id: 'intranet.latest-official',
    order: 45,
    permission: 'huvela.intranet.view',
    visible: async ctx => hasSpaces(ctx, {}),
    data: async ctx => ({ items: (await latestOfficial(ctx, {})).items.map(line) }),
  }));
}
