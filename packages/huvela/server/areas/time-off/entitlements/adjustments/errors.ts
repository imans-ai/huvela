/**
 * The typed errors of the balance-adjustment part. A refused rule is named by
 * `huvela.time_off_changes.errors.<rule>` and, when it is about an input, names the field so a form
 * marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.time_off_changes.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `time-off adjustments: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'time_off_balance_adjustment' | 'time_off_entitlement_lot'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `time-off adjustments: no ${subject}` });
}
