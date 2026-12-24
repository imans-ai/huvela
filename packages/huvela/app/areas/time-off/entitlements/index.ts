/**
 * Operation group `entitlements` of the `time-off` area, client side: the balance card and the
 * wording of quantities, re-exported by the area's client entry (`app/areas/time-off/index.ts`).
 * Never imports `server/`; `./types` mirrors the balance routes.
 */
export { default as BalanceCard } from './BalanceCard.vue';
export { positive, quantityText } from './words';
export type { LotState, LotView, TypeBalanceView, Unit } from './types';
export * from './adjustments';
