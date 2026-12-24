/**
 * Operation group `feed` of the `intranet` area, client side: the feed in the decided order
 * (`FeedList`, `useFeed`), one card (`PublicationCard`) and the Home cards "Important" and "Latest
 * official". Re-exported by the area's client entry. Never imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import { confirmationHomeCards } from '../announcements';
import ImportantCard from './ImportantCard.vue';
import LatestOfficialCard from './LatestOfficialCard.vue';

/**
 * The intranet's Home cards, the same ids as the server's (`server/composition/intranet/feed.ts`,
 * and the Read Confirmation's from `server/composition/intranet/announcements.ts`): the area's
 * client entry exports one list.
 */
export const homeCards = [
  ...confirmationHomeCards,
  defineHomeCard({ id: 'intranet.important', component: ImportantCard }),
  defineHomeCard({ id: 'intranet.latest-official', component: LatestOfficialCard }),
];

export { useFeed } from './queries';
export type { FeedFilter } from './queries';
export { FEED_TABS, appendPage } from './types';
export type { FeedPage, FeedTab, HomeLine } from './types';
export { default as FeedList } from './FeedList.vue';
export { default as PublicationCard } from './PublicationCard.vue';
