/**
 * The subject kinds of the recurring pay records (ADR 0013), registered from the groups'
 * composition files, and the capabilities and codes their commands and reads go by.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const recurringElementKind = defineSubjectKind('pay_recurring_element');

/** The fact group of contractual Recurring Pay Elements, written by Movements. */
export const RECURRING_GROUP = 'pay.recurring';

/** The Request Type of a manual operational line. */
export const RECURRING_REQUEST = 'pay.recurring_change';

/**
 * Reads of recurring lines, authorisations, accounts and tax facts for a specialist: the Grant over
 * pay the payroll analyst, the payroll approver and the administrator hold (base group's code).
 */
export const PAY_VIEW = 'huvela.pay.view';

/** Writes of recurring lines, authorisations, Payees, oppositions and tax facts. */
export const PAY_MANAGE = 'huvela.pay.manage';

/**
 * The person's own pay facts ("My pay"), under the self rule (base group's code): own lines,
 * own account and destination, own declarations, own Opposition Record.
 */
export const PAY_VIEW_OWN = 'huvela.pay.view_own';

/**
 * The function bonus of CLT art. 62, II: the Pay Element whose fraction of base pay
 * `server/composition/worktime/` passes to the pack's `validateArrangement`. The starter element of
 * the Brazil pack.
 */
export const FUNCTION_BONUS_ELEMENT = 'function_premium';
