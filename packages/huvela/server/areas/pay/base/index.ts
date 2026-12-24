/**
 * Operation group `base` of the `pay` area, server side: base pay and Pay Schedules (ADR 0051),
 * re-exported by the area's entry point.
 *
 * - The fact group `base_pay` (`basePayGroup`), registered with the `people` area's registry from
 *   the composition root: a hire of a relationship on payroll requires it, and `pay_change`,
 *   `contract_change` and `job_change` may carry it. Its values go in through a Movement's `facts`
 *   slot: `{ amount, payUnit, unitDescription?, payScheduleId? }`, the amount in the Legal Entity's
 *   currency. Written only by Movements and Import Runs.
 * - Pay Schedules: `savePaySchedule`, `paySchedules`, `getPaySchedule`, `payPeriods`.
 * - Stable reads for other areas (no access projection; the caller decides access for its own
 *   subject): `basePay` / `basePayMany`, `basePaySegments` (dated segments with day counts, never a
 *   prorated amount) and `floorStatus` (the salary floor resolved and compared, for worklists and
 *   payroll's blocking findings). `payFacts` and `payrollInputs`, which add the Recurring Pay
 *   Elements and the other pay facts, are the `recurring` group's.
 * - The salary floor: the Rule Parameter `pay.salary_floor` (`salaryFloor`, in the area's
 *   `ports.ts`), compared by the pack's `pay.statutory` across Pay Units and contracted hours. A
 *   below-floor amount is refused by the fact group's validation once the floor resolves.
 * - Screens, through the access module: `payOf` (the Person Record tab Pay, `huvela.pay.view`, Grant
 *   only) and `myPay` ("My pay", `huvela.pay.view_own`, the self rule, workers only).
 * - The import sheet `pay.base_pay` (`basePaySheet`, `importBasePay`).
 * - Event `pay.basePay.changed.v1` (references only); the Processing Registry activity
 *   `pay.base_pay` with export and erase handlers.
 *
 * Hidden: the Timeline and the area's subject rows; the Legal Entity's default schedule, created
 * from the pack's rules the first time it is needed; which pack serves and what a records-only
 * country allows; period generation; resolving the floor with the relationship's Job, function and
 * hours band. Huvela computes no gross-to-net, tax or net
 * figure (ADR 0050).
 */
export { BASE_PAY_GROUP, basePayGroup, validateBasePay } from './fact-group';
export type { BasePayContext, BasePayFact } from './fact-group';
export { getPaySchedule, payPeriods, paySchedules, savePaySchedule } from './schedules';
export type { PayScheduleView, SavePayScheduleInput } from './schedules';
export { basePay, basePayMany, basePaySegments, floorStatus, hasBasePay, myPay, payOf } from './reads';
export { transportShare } from './transport';
export type { BasePayEntry, BasePaySegment, MyPayView, PayView } from './reads';
export { BASE_PAY_SHEET, basePaySheet, importBasePay } from './import-sheet';
export type { ImportBasePayInput } from './import-sheet';
export { PAY_TAB, payTabRule, registerPayBase } from './registration';
export { basePayChanged, payScheduleSaved } from './events';
export { payScheduleKind } from './kinds';
export { DECREASE_REASON_CLASSES, PAYMENT_RULES, PAY_UNITS, SCHEDULE_FREQUENCIES, isDecrease } from './domain/base-pay';
export type { PayPeriod, PayUnit, PaymentRule, ScheduleFrequency } from './domain/base-pay';
export type { FloorReference, FloorStatus } from './domain/floor';
export * as payBaseInputs from './inputs';
