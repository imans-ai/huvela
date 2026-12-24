/**
 * The typed errors of the group. A refused rule is named by `huvela.time_off_programming.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it. A refused review carries its
 * issues in `details`, so the form shows every check with its level.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import type { ProgrammingIssue } from './ports';

const KEY = 'huvela.time_off_programming.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `time-off programming: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** A review whose errors (or undecided exceptions) stop the programming. */
export function refusedReview(rule: 'review_errors' | 'exceptions_undecided' | 'override_required', issues: readonly ProgrammingIssue[]): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError('domain_rule_violated', { i18nKey, params: { count: issues.length }, message: `time-off programming: ${rule}`, details: { rule, checks: issues } });
}

export function notFound(subject: 'time_off_vacation_programming' | 'time_off_vacation_opening' | 'time_off_thirteenth_advance_election' | 'employment_relationship' | 'time_off_entitlement_lot' | 'absence_type'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `time-off programming: no ${subject}` });
}
