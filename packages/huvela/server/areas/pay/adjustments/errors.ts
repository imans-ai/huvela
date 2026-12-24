/**
 * The typed errors of the group. A refused rule is named by `huvela.pay.adjustments.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.pay.adjustments.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `pay.adjustments: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'pay_collective_adjustment' | 'pay_adjustment_row' | 'agreement_clause_version' | 'pay_lapsed_clause'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `pay.adjustments: no ${subject}` });
}
