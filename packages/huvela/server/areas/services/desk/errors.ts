/**
 * The typed errors of Desks and Desk Services. A refused rule is named by
 * `huvela.services.desk.errors.<rule>` and, when it is about an input, names the field so a form
 * marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import { DESK_KEY } from './kinds';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${DESK_KEY}.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `services: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'desk' | 'service'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `services: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `services: needs ${permission}` });
}
