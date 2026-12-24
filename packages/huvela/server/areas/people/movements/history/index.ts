/**
 * Operation group `movements/history` of the `people` area, server side: the career history,
 * re-exported by the area's entry point.
 *
 * - Queries: `personHistory` (the Person Record's History tab, HR), `reportHistory` (a manager's
 *   report page), `myHistory` (the person's own record) and `history` (HR's view of a Person or a
 *   relationship, for other modules).
 * - `registerHistoryContributor`: another group or area adds entries (each with a Data Class, an
 *   audience floor and a title safe at that floor; an imported row labelled as migrated).
 *
 * Each chapter carries its fact lanes: every fact group's Timeline periods with their Movement and
 * Import Run references, values in words, a class the viewer does not read drawn as placeholders.
 *
 * Hidden: one chapter per relationship; the corrected outcome by default; filtering per audience
 * (reason classes for the person, no exit reasons for the manager, amounts only with the class) on
 * the classes the access module says the viewer reads.
 */
export { history, myHistory, personHistory, reportHistory } from './history';
export type { CareerHistoryView, HistoryChapter, HistoryEntry, HistoryGroup, HistoryInput, HistoryView } from './history';
export type { HistoryLabel, HistoryLane, HistoryPeriod } from './lanes';
export { historyContributors, registerHistoryContributor } from './ports';
export type { ContributedEntry, HistoryContributor } from './ports';
export { AUDIENCES } from './domain/audience';
export type { Audience } from './domain/audience';
export { HISTORY_TAB, registerMovementsHistory } from './registration';
export * as historyInputs from './inputs';
