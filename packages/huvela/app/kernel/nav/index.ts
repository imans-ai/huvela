/**
 * Client entry point of the `nav` kernel module: Home. Never imports `server/` (ADR 0010).
 *
 * Search: `useSearchResults(text, group?)` reads `GET /api/huvela/ui/nav/search` (results grouped by
 * source, a source that failed marked unavailable), `SearchBox` is the box (Home's `nav.search`
 * card and the search page `/huvela/search`). "For you now" is the Home card `nav.for-you-now`;
 * on a phone Home shows the first `PHONE_CARD_CAP` cards and the rest behind "More".
 *
 * `useHomeCards()` is everything the Home page needs: one request to the Home query, joined with
 * the card components every client entry declares (`app/client-entries.ts`), in an `HuvelaQuery`
 * that `HuvelaRegion` renders. A card the server sends but no client entry declares is left out.
 */
import { clientEntries } from '../../client-entries';
import { inject } from 'vue';
import { type HuvelaQuery, homeCardsOf, useHuvelaQuery } from '../screens';
import { type ShownHomeCard, arrangeHomeCards } from './arrange';
import { navHomeCards } from './cards';

export { PHONE_CARD_CAP, behindMore } from './arrange';
export type { ShownHomeCard } from './arrange';
export { MIN_SEARCH_TEXT, outcomeOf, searchable, useSearchResults } from './search';
export type { SearchGroupView, SearchHitView, SearchOutcome, SearchResponse } from './search';
export { textOf } from './for-you';
export type { ForYouData, ForYouItemView, NavTextView } from './for-you';
export { default as SearchBox } from './SearchBox.vue';
export type { WelcomeData } from './cards';

/** What `GET /api/huvela/ui/nav/home` answers. */
interface HomeResponse {
  readonly cards: readonly { readonly id: string; readonly data: unknown }[];
}

/**
 * Every declared Home card, read when first needed rather than at import: an area's component may import
 * this module, and the list of client entries is not built yet while that import is evaluated.
 */
let declaredCards: ReturnType<typeof homeCardsOf> | undefined;
function cardsDeclared(): ReturnType<typeof homeCardsOf> {
  declaredCards ??= [...navHomeCards, ...clientEntries.flatMap(([, entry]) => homeCardsOf(entry))];
  return declaredCards;
}

/** The viewer's Home cards, in order, each with its component and data. */
export function useHomeCards(): HuvelaQuery<ShownHomeCard[]> {
  const demoCard = inject<ReturnType<typeof homeCardsOf>[number] | null>('huvela-demo-home-card', null);
  return useHuvelaQuery<HomeResponse, ShownHomeCard[]>('/api/huvela/ui/nav/home', {
    select: response => arrangeHomeCards(response.cards, demoCard ? [...cardsDeclared(), demoCard] : cardsDeclared()),
    isEmpty: cards => cards.length === 0,
  });
}
