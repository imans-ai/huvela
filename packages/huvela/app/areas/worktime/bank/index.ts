/**
 * Operation group `bank` of the `worktime` area, client side: the position (`BankPosition`), the
 * specialist's overview, plans and manual entries. Never imports `server/`.
 */
export { default as BankPosition } from './BankPosition.vue';
export { useHourBankOverview, useHourBankPlans, useMyHourBank, usePostManualEntry } from './queries';
export { hoursMinutes as bankHours } from './types';
export type { BankView, EntryView, LotView, OverviewRow, PlanView } from './types';
