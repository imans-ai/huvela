/**
 * The typed errors of the group. A refused rule is named by `huvela.pay.elements.errors.<rule>` and,
 * when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.pay.elements.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `pay.elements: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** Refuses with the first issue of a check, naming its field. */
export function refuseIssues(issues: readonly { readonly field: readonly string[]; readonly labelKey: string }[]): HuvelaError {
  const first = issues[0]!;
  const rule = first.labelKey.split('.').at(-1) ?? 'invalid';
  return new HuvelaError('invalid_input', {
    i18nKey: first.labelKey,
    message: `pay.elements: ${rule}`,
    details: { rule, issues: issues.map(issue => ({ path: [...issue.field], code: issue.labelKey.split('.').at(-1) ?? 'invalid', message: issue.labelKey })) },
  });
}

export function notFound(subject: 'pay_element' | 'pay_element_classification'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `pay.elements: no ${subject}` });
}
