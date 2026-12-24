/**
 * The typed errors of the group. A refused rule is named by `huvela.people.identity_persons.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.identity_persons.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'person' | 'person_identifier' | 'people_setting'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people: no ${subject}` });
}

/** The Person exists but is outside the viewer's population: the record's no-access state. */
export function outsidePopulation(): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.outside_population`, details: { rule: 'access.outside_population' }, message: 'people: outside the population' });
}
