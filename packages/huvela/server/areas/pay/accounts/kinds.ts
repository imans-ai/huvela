/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the codes its commands and reads go by.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const accountRequestKind = defineSubjectKind('pay_account_request');

/** The Request Type of a payment account change: four eyes, no sole authority. */
export const ACCOUNT_REQUEST = 'pay.account_change';

/** A worker asks for their own account change: a code of this area under the self rule. */
export const REQUEST_OWN_ACCOUNT = 'huvela.pay.request_account';

/** Deciding a change: a code of its own, never part of `huvela.pay.manage`. */
export const DECIDE_ACCOUNT = 'huvela.pay.decide_account';

/** The window before a payment date in which a decided change is a blocking finding, in days. */
export const RECENT_CHANGE_WINDOW_DAYS = 10;
