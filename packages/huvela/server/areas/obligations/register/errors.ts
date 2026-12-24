/**
 * The typed errors of the area. A refused rule is named by `huvela.obligations.register.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.obligations.register.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `obligations: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function noPermission(permission: string): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `obligations: the session lacks ${permission}` });
}

export function notFound(subject: 'obligation' | 'obligation_definition' | 'document' | 'filing_requirement' | 'filing_revision' | 'filing_impact' | 'filing_package' | 'response'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `obligations: no ${subject}` });
}
