/**
 * Operation group `base` of the `pay` area, client side: base pay and Pay Schedules. Re-exported by
 * the area's client entry (`app/areas/pay/index.ts`). Never imports `server/`.
 *
 * - Contributions: the base pay step of the Movement form (the hire's draft renders it) and the
 *   Person Record tab Pay, both through the `people` area's frames.
 * - `useMyPay` and `PayHistory` for "My pay"; `PaySchedulesSection` for Pay settings;
 *   `usePaySchedules` and `usePayOf` for any screen that needs them.
 */
import { registerMovementStep, registerRecordTab } from '../../people';
import BasePayStep from './BasePayStep.vue';
import PayTab from './PayTab.vue';
import { BASE_PAY_STEP, PAY_TAB } from './types';

registerMovementStep({ id: BASE_PAY_STEP, labelKey: 'huvela.pay.base.group', order: 70, component: BasePayStep });
registerRecordTab({ id: PAY_TAB, labelKey: 'huvela.pay.base.tab.label', order: 60, component: PayTab });

export { useMyPay, usePayOf, usePaySchedules } from './queries';
export { myPaySections, registerMyPaySection } from './my-pay-sections';
export { default as PayHistory } from './PayHistory.vue';
export { default as PaySchedulesSection } from './PaySchedulesSection.vue';
export { BASE_PAY_STEP, PAY_TAB, PAY_UNITS, SCHEDULE_FREQUENCIES } from './types';
export type { BasePayEntry, BasePayProposal, MyPayView, PayRelationshipView, PayScheduleRow, PayUnit, PayView } from './types';
