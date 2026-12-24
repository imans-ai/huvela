/**
 * The typed errors of the group. A refused rule is named by
 * `huvela.people.movements_reorganizations.errors.<rule>` and, when it is about an input, names the
 * field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.movements_reorganizations.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export function reorganizationNotFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'reorganization' }, message: 'people: no reorganization' });
}

export function needsOrgManage(): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission: 'huvela.org.manage' } });
}
