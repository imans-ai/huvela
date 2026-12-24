/**
 * The typed errors of the group. A refused rule is named by
 * `huvela.people.relationships_external.errors.<rule>` and, when it is about an input, names the
 * field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.relationships_external.errors';

/** The copy key of a rule's message, for fact-group issues that are not thrown. */
export const issueKey = (rule: string) => `${KEY}.${rule}`;

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'external_party' | 'classification_review' | 'employment_relationship'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people: no ${subject}` });
}
