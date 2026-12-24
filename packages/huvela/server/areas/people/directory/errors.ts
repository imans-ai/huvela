/**
 * The typed errors of the group. A refused rule is named by `huvela.people.directory.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.people.directory.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people.directory: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/**
 * Not in the Directory: an unknown Person, someone not listed on the date, outside the viewer's
 * scope or under a Visibility Restriction. One answer for all, so a card never tells which.
 */
export function notListed(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'person' }, message: 'people.directory: not listed' });
}

export function notFound(subject: 'visibility_restriction' | 'person' | 'org_unit'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people.directory: no ${subject}` });
}
