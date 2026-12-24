/**
 * Operation group `results` of the `payroll` area, client side (level 1): the result panel of a run
 * with its matching queue, variances and acceptance, re-exported by the area's client entry
 * (`app/areas/payroll/index.ts`). Never imports `server/`.
 */
export * from './queries';
export * from './types';
export { isOpen, nextInQueue, queueCounts, queueOrder } from './queue';
export { default as MatchPane } from './MatchPane.vue';
export { default as ResultPanel } from './ResultPanel.vue';
