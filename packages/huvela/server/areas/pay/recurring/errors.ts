/**
 * The typed errors of the `pay` area's groups. A refused rule is named by
 * `huvela.pay.<group>.errors.<rule>` and, when it is about an input, names the field so a form marks
 * it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

export type PayGroup = 'recurring' | 'authorisations' | 'accounts' | 'tax' | 'employer';

/** A refusal of a group's rule. */
export function refuseIn(group: PayGroup, code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'unsupported', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `huvela.pay.${group}.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `pay: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** Several issues of one input at once, each on its field. */
export function refuseIssues(group: PayGroup, issues: readonly { readonly field: readonly string[]; readonly labelKey: string }[]): HuvelaError {
  const first = issues[0]!;
  const rule = first.labelKey.split('.').at(-1) ?? 'invalid';
  return new HuvelaError('invalid_input', {
    i18nKey: first.labelKey,
    message: `pay: ${rule}`,
    details: { rule, issues: issues.map(issue => ({ path: [...issue.field], code: issue.labelKey.split('.').at(-1) ?? 'invalid', message: issue.labelKey })) },
  });
}

export function notFoundIn(subject: string): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `pay: no ${subject}` });
}
