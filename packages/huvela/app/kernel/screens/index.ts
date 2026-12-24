/**
 * Client entry point of the client conventions every Huvela screen follows (`README.md` in this
 * folder). A page imports from here and from the client entry of the module it shows, nothing else.
 *
 * - Reading: `useHuvelaQuery(path, { select, isEmpty })` → `HuvelaRegion` renders every state.
 * - Changing: `useHuvelaCommand(method, path)` → `run(input, { expectedVersion, idempotencyKey })`.
 * - States: `HuvelaRegion` (loading, empty, error, not-found, no-access), `HuvelaNothingForYou`.
 * - Landing pages: `HuvelaSectionLanding`.
 * - Tables: `HuvelaTable` (a `UTable` from `@3xl`, one block per record below it).
 * - Lists: `useHuvelaListState({ filters, defaults, pageSize })` holds search, filters and page in the
 *   URL; `useHuvelaList(path, list)` reads one page of it (`ListPage`).
 * - What a client entry exports for the app to collect: `ClientEntry`, `defineHomeCard`.
 */
export { useHuvelaQuery, useScreensFetch } from './query';
export type { HuvelaQuery, HuvelaQueryOptions, QueryParams, ScreensFetch } from './query';
export { useHuvelaCommand } from './command';
export type { HuvelaCommand, CommandRunOptions } from './command';
export { useHuvelaList, useHuvelaListState } from './list';
export type { HuvelaListOptions, HuvelaListState, ListPage, ListReadState } from './list';
export { LIST_PAGE_SIZES, dateOf, dayOf } from './list-state';
export type { ListFilterField, ListFilterSpec, ListFilters, ListPeriod, ListRequest } from './list-state';
export { describeFailure } from './failure';
export type { Failure, RegionStatus } from './failure';
export { sectionRows } from './landing';
export type { SectionRow } from './landing';
export { defineHomeCard, homeCardsOf } from './entry';
export type { ClientEntry, HomeCard } from './entry';
export { default as HuvelaRegion } from './HuvelaRegion.vue';
export { default as HuvelaNothingForYou } from './HuvelaNothingForYou.vue';
export { default as HuvelaSectionLanding } from './HuvelaSectionLanding.vue';
export { default as HuvelaTable } from './HuvelaTable.vue';
export { blankTableHeader, installShellViewport, watchScreenData } from './first-render';
