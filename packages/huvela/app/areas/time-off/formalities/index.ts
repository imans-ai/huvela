/**
 * Operation group `formalities` of the `time-off` area, client side, re-exported by the area's
 * client entry. Never imports `server/`.
 *
 * - `FormalityList`: the steps of one absence, with local completion and waiver for HR.
 * - Composables: `useAbsenceFormalities`, `useFormalityWorklist`, `useCompleteFormality`,
 *   `useWaiveFormality`.
 */
export { default as FormalityList } from './FormalityList.vue';
export { default as CompleteFormalityForm } from './CompleteFormalityForm.vue';
export { useAbsenceFormalities, useCompleteFormality, useFormalityWorklist, useWaiveFormality } from './queries';
export type { CompleteFormalityPayload } from './queries';
export { formalityTitleKey, timingColor } from './types';
export type { Formality, FormalityState, FormalityTiming, FormalityWorkItem, FormalityWorklist } from './types';
