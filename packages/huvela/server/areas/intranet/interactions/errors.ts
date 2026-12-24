/**
 * The typed errors of posts, comments, reactions and the Community Guidelines. A refused rule is
 * named by `huvela.intranet.interactions.errors.<rule>` and, when it is about an input, names the
 * field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.intranet.interactions.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `intranet: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule, ...params },
  });
}

/** The person has not confirmed the current Community Guidelines: the screen shows them, then retries. */
export function guidelinesRequired(version: number): HuvelaError {
  return refuse('domain_rule_violated', 'guidelines_required', null, { version });
}

/** The actor may not do this to this record: not its author, not a place they may post in. */
export function notAllowed(rule: 'not_author' | 'cannot_post_here' | 'no_person'): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.${rule}`, params: {}, message: `intranet: ${rule}`, details: { rule } });
}

export function notFound(subject: 'attachment' | 'comment' | 'publication'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `intranet: no ${subject}` });
}
