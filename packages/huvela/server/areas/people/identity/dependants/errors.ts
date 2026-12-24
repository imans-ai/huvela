/**
 * The typed errors of the group. A refused rule is named by
 * `huvela.people.identity_dependants.errors.<rule>` and, when it is about an input, names the field
 * so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.identity_dependants.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** Several field issues at once (a purpose's required fields). */
export function refuseFields(issues: readonly { readonly field: string; readonly rule: string }[]): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: `${KEY}.purpose_fields`,
    message: 'people: the purpose\'s fields are not valid',
    details: { rule: 'purpose_fields', issues: issues.map(issue => ({ path: ['data', issue.field], code: issue.rule, message: `${KEY}.${issue.rule}` })) },
  });
}

export function notFound(subject: 'person' | 'people_dependant' | 'people_dependant_designation'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people: no ${subject}` });
}
