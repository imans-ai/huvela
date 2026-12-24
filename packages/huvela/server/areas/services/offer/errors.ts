/**
 * The typed errors of the Service Catalog. A refused rule is named by
 * `huvela.services.offer.errors.<rule>` and, when it is about an input, names the field so a form
 * marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.services.offer.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = rule === 'kiosk_not_allowed' ? `huvela.services.kiosk.errors.${rule}` : `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `services: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'service' | 'relationship'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `services: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `services: needs ${permission}` });
}
