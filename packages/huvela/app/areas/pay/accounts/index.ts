/**
 * Operation group `accounts` of the `pay` area, client side: Payment Accounts, Payment Destinations
 * and the requests that change them, decided by four eyes. Re-exported by the area's client entry
 * (`app/areas/pay/index.ts`). Never imports `server/`.
 *
 * - `PaymentAccountForm`: the worker's own request on "My pay", or HR's on the worker's behalf.
 * - `PaymentAccountsPanel`: where pay goes per relationship, the requests and the way to ask.
 * - `DecideAccountForm` and `useAccountRequests` for the payment accounts page.
 */
export { useAccountRequests, useDecideAccountChange, useRequestAccountChange } from './queries';
export { default as DecideAccountForm } from './DecideAccountForm.vue';
export { default as PaymentAccountForm } from './PaymentAccountForm.vue';
export { default as PaymentAccountsPanel } from './PaymentAccountsPanel.vue';
export { REQUEST_STATES, requestColor } from './types';
export type { AccountRequestView, DestinationView, PaymentRelationship, PaymentView, RequestState, SchemeDescription, SchemeField } from './types';
