/**
 * The typed errors of the group. A refused rule is named by
 * `huvela.people.identity_personal_data.errors.<rule>` and, when it is about an input, names the
 * field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.identity_personal_data.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'version_conflict', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people personal data: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'person' | 'people_change_request'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people personal data: no ${subject}` });
}
