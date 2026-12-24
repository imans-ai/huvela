/**
 * The typed errors of Service Requests. A refused rule is named by
 * `huvela.services.requests.errors.<rule>` and, when it is about an input, names the field so a form
 * marks it. A request the viewer may not read is `not_found`, never "forbidden": its existence is
 * not revealed.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import { REQUESTS_KEY } from './kinds';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const prefix = rule.startsWith('kiosk_') ? 'huvela.services.kiosk' : rule.startsWith('letter_') || rule === 'attachment_limit' ? 'huvela.services.letters' : REQUESTS_KEY;
  const i18nKey = `${prefix}.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `services: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'service_request' | 'service' | 'relationship' | 'message' = 'service_request'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `services: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `services: needs ${permission}` });
}
