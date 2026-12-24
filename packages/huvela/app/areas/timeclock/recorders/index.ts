/**
 * Operation group `recorders` of the `timeclock` area, client side: the Recorder Classification
 * badge, the Recorders list and the form that adds an external Recorder, re-exported by the area's
 * client entry. Never imports `server/`.
 */
export { default as RecorderBadge } from './RecorderBadge.vue';
export { default as RecorderForm } from './RecorderForm.vue';
export { useAddRecorder, useChainCheck, useRecorder, useRecorderOptions, useRecorders } from './queries';
export type { AddRecorderInput, ChainCheck, ClassificationOption, RecorderOptions, RecorderView } from './queries';
