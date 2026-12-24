/**
 * Operation group `programming` of the `time-off` area, client side: Brazilian vacation and, later,
 * Collective Absences and Blackout Periods. Re-exported by the area's client entry
 * (`app/areas/time-off/index.ts`). Never imports `server/`.
 *
 * - Composables: `useMyVacation`, `useVacationOf`, `useProgrammingDetail`, `useProgrammingWorklist`,
 *   `useVacationRisks`, `useProgrammingBoard`.
 * - Components: `MyVacationPanel` (For me; the time-off For me page embeds it), `LotCard`,
 *   `VacationForm` (both doors, live checks), `ChecksList`, `RiskList` (`VacationRiskList` of the
 *   module map), `ProgrammingBoard`, `ProgrammingList`, `ThirteenthAdvanceCard`.
 */
export { lensBase, useMyVacation, useProgrammingBoard, useProgrammingDetail, useProgrammingWorklist, useVacationOf, useVacationRisks } from './queries';
export { BUCKET_COLOR, LEVEL_COLOR, STATE_COLOR, accruingLot, daysOf, endFor, inMonth, monthsFrom, packKey, placeableLots, rangeOf, regimeKey, sortIssues } from './logic';
export type {
  BoardRow, BoardView, CheckLevel, ElectionRow, Lens, LotRow, MyVacation, PeriodRow, ProgrammingDetail, ProgrammingIssue, ProgrammingResult, ProgrammingReview,
  ProgrammingRow, ProgrammingState, RiskBucket, RiskItem, RisksView, VacationOf, WorkerChoice, Worklist,
} from './types';
export { default as ChecksList } from './ChecksList.vue';
export { default as LotCard } from './LotCard.vue';
export { default as MyVacationPanel } from './MyVacationPanel.vue';
export { default as ProgrammingBoard } from './ProgrammingBoard.vue';
export { default as ProgrammingList } from './ProgrammingList.vue';
export { default as RiskList } from './RiskList.vue';
export { default as ThirteenthAdvanceCard } from './ThirteenthAdvanceCard.vue';
export { default as VacationForm } from './VacationForm.vue';
export * from './collective';
export * from './blackouts';
