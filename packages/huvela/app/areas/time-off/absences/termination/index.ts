/**
 * The termination part of operation group `absences` of the `time-off` area, client side,
 * re-exported by the group's client entry. Never imports `server/`.
 *
 * - `RestorationList`: HR's worklist after a termination, with restore and "leave as it is".
 * - Reads and commands: `useTerminationWorklist`, `useRestoreAfterTermination`,
 *   `useDismissTerminationEffect`.
 */
export { default as RestorationList } from './RestorationList.vue';
export { default as DismissEffectForm } from './DismissEffectForm.vue';
export { useDismissTerminationEffect, useRestoreAfterTermination, useTerminationWorklist } from './queries';
export type { TerminationAction, TerminationEffect, TerminationEffectResult, TerminationEffectState, TerminationWorklist } from './types';
