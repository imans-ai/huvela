/**
 * The typed errors of the completeness group's commands. A refused rule is named by
 * `huvela.people.requirements_completeness.errors.<rule>` and, when it is about an input, names the
 * field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.requirements_completeness.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people.completeness: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'requirement_exemption'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people.completeness: no ${subject}` });
}
