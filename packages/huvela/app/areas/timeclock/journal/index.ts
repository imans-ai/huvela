/**
 * Operation group `journal` of the `timeclock` area, client side (Client): the punch
 * (`PunchButton`), the receipt (`ReceiptCard`, and the HTML file it downloads), and the composables
 * of the punch page and the receipts list. Re-exported by the area's client entry. Never imports
 * `server/`.
 */
export { default as PunchButton } from './PunchButton.vue';
export { default as ReceiptCard } from './ReceiptCard.vue';
export { useMyReceipts, useMyTime, usePunch } from './queries';
export { hoursMinutes, localDateLabel, newTapKey, offsetLabel, serverNowMs, serverOffset, wallClock } from './clock';
export { receiptFileName, receiptHtml } from './receipt-html';
export type { ReceiptLabels } from './receipt-html';
export { receiptLabels, receiptNotice, receiptTitle } from './receipt-labels';
export type { ClassificationLabel, MyTimeRelationship, MyTimeView, PunchAlert, PunchAnnotation, PunchInput, PunchResult, ReceiptView, ReceiptsPage } from './types';
export { myTimeSections, registerMyTimeSection } from './sections';
export type { MyTimeSection } from './sections';
