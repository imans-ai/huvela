/**
 * The typed errors of the group. A refused rule is named by
 * `huvela.people.identity_protected.errors.<rule>` and, when it is about an input, names the field
 * so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.identity_protected.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'person' | 'people_statutory_declaration' | 'people_quota_eligibility'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `people: no ${subject}` });
}

/** A Composition Release opens only under the diversity Aggregate Entitlement, never row by row. */
export function aggregateOnly(): HuvelaError {
  return new HuvelaError('no_access', {
    i18nKey: `${KEY}.aggregate_only`,
    message: 'people: a Composition Release is read under the diversity Aggregate Entitlement only',
    details: { rule: 'aggregate_only' },
  });
}
