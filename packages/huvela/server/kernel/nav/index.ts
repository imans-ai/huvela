/**
 * Server entry point of the `nav` kernel module: Home cards.
 *
 * A module that contributes a card to Home registers its rule from its composition file and
 * declares the card's component, under the same id, in its client entry (`app/kernel/screens`
 * explains the client half):
 *
 * ```ts
 * // server/composition/tasks.ts
 * registerHomeCard(defineHomeCard({
 *   id: 'tasks.mine',
 *   permission: 'huvela.self.use',
 *   visible: async ctx => (await tasks.openCount(ctx, {})) > 0,
 *   data: async ctx => ({ open: await tasks.openCount(ctx, {}) }),
 * }));
 * ```
 *
 * `homeCards(ctx, {})` is the one query Home calls: the cards whose rules pass, in order, with
 * their data. What it hides: the registry, ordering, the Permission check and the welcome card
 * every viewer gets first.
 *
 * Search and "For you now": a module that has something to find, or something that needs the person
 * now, registers a source from its composition file; `nav` asks every source at once and a source
 * that fails is reported, never fatal.
 *
 * ```ts
 * registerSearchSource(defineSearchSource({
 *   key: 'services.articles',
 *   labelKey: 'huvela.services.search.articles',
 *   search: (ctx, { folded, limit }) => services.searchArticles(ctx, { folded, limit }),
 * }));
 * registerForYouSource(defineForYouSource({ key: 'inbox.waiting', items: ctx => inbox.firstWaiting(ctx, {}) }));
 * ```
 *
 * `search(ctx, { text, groups? })` is the one query the search box calls; `forYouNow(ctx)` feeds
 * the Home card `nav.for-you-now`. What they hide: the registries, parallel asking with a
 * deadline, each source's own visibility, folding, capping and the unavailable state.
 *
 * Sections and navigation items are not here: they are Manifest data (`manifest/navigation.ts`).
 */
export { defineHomeCard, homeCards, registerDemoViewerName, registerHomeCard } from './home';
export type { HomeCardData, HomeCardRule, HomeCardView, HomeCardsView } from './home';
export { defineSearchSource, registerSearchSource, search } from './search';
export type { SearchGroupView, SearchHit, SearchInput, SearchRequest, SearchSource, SearchView } from './search';
export { defineForYouSource, forYouNow, registerForYouSource } from './for-you';
export type { ForYouItem, ForYouItemView, ForYouSource, ForYouView, NavText } from './for-you';
export { foldSearchText } from './domain/fold';
