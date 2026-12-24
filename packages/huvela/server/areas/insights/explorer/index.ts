/**
 * Operation group `explorer` of the `insights` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/insights/index.ts`), which lists one line
 * per group.
 */
export { EXPLORE, SHARE, explore, explorerOptions, explorerQuerySchema, retainExploration } from './explore';
export type { Exploration, ExplorerQuery } from './explore';
export { confirmDefinitionChange, deleteView, expireSavedView, expireSavedViewWork, pinboard, pinboardKind, savePinboard, saveView, savedViewKind, scheduledView, shareView, view, views } from './views';
export type { ShareTarget } from './views';
