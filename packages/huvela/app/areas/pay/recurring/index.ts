/**
 * Operation group `recurring` of the `pay` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/pay/index.ts`). Never imports `server/`.
 *
 * - Contribution: the contractual elements step of the Movement form (the hire's draft renders it),
 *   through the `people` area's frame, for the fact group `pay.recurring`.
 * - `RecurringElementsList` (lines with their terms, origin, days and status; change and end for
 *   lines written by commands), `StartRecurringForm`, `RecurringLineForm`, `PayRecordsSection`
 *   (this group's part of the Pay tab).
 * - `useRecurringList`, `usePayRecordsOf`, `useMyPayRecords` and the commands behind the forms.
 */
import { registerMovementStep } from '../../people';
import RecurringElementsStep from './RecurringElementsStep.vue';
import { RECURRING_STEP } from './types';

registerMovementStep({ id: RECURRING_STEP, labelKey: 'huvela.pay.recurring.group', order: 75, component: RecurringElementsStep });

export { useChangeRecurring, useEndRecurring, useMyPayRecords, usePayRecordsOf, useRecurringList, useStartRecurring } from './queries';
export type { MyPayRecordsView, PayRecordsView } from './queries';
export { default as RecurringElementsList } from './RecurringElementsList.vue';
export { default as RecurringElementsStep } from './RecurringElementsStep.vue';
export { default as RecurringLineForm } from './RecurringLineForm.vue';
export { default as StartRecurringForm } from './StartRecurringForm.vue';
export { default as PayRecordsSection } from './PayRecordsSection.vue';
export { COMMAND_ORIGINS, RECURRING_STEP, termsOf, termsState } from './types';
export type { CommandOrigin, RecurringFact, RecurringOrigin, RecurringStatus, RecurringTerms, RecurringView, TermsState } from './types';
