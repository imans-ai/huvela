/** The hand-off part of operation group `absences`, client side: the attendance-gap worklist. */
export { default as ClassifyGapForm } from './ClassifyGapForm.vue';
export { useClassifyGap, useGapWorklist } from './queries';
export type { GapDecision, GapItem, GapWorklist } from './queries';
