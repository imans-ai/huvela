/**
 * Operation group `accounts` of the `pay` area, server side: Payment Accounts, Payment Destinations
 * and the requests that change them, decided by four eyes. Re-exported by the area's entry point.
 *
 * - `requestAccountChange` (the worker, or HR on their behalf), `decideAccountChange` (a holder
 *   of the case's step who is neither the worker nor the requester, with a verification note; the
 *   destination is written as the effect of the Request Type `pay.account_change`),
 *   `withdrawAccountChange`.
 * - `paymentDestination` (stable, no access projection): the account a relationship is paid into.
 * - Screens: `accountRequests`, `paymentOf`, `myPaymentAccount`.
 * - The pack port `pay.paymentSchemes` (in `ports.ts`) and the notification `pay.account_request`.
 *
 * Hidden: the scheme check and masking, the records-only schemes, who may decide.
 */
export { accountRequests, decideAccountChange, destinationTimeline, myPaymentAccount, paymentDestination, paymentOf, requestAccountChange, withdrawAccountChange } from './accounts';
export type { AccountRequestView, DecideAccountChangeInput, DestinationView, PaymentDestination, PaymentView, RequestAccountChangeInput } from './accounts';
export { ACCOUNT_REQUEST, DECIDE_ACCOUNT, RECENT_CHANGE_WINDOW_DAYS, REQUEST_OWN_ACCOUNT, accountRequestKind } from './kinds';
export { accountRequestNotice } from './notices';
export { accountRequestType, registerPayAccounts } from './registration';
export { schemesFor } from './schemes';
export { REQUEST_STATES, changedRecently, validIban } from './domain/accounts';
export type { RequestState } from './domain/accounts';
export * as payAccountsInputs from './inputs';
