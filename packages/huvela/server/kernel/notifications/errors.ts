/**
 * The typed errors of the notifications module, named by `huvela.notifications.errors.<rule>` so a
 * screen can say why and a test can assert it. Internal to the module.
 */
import { HuvelaError } from '../errors';

/** A refused input or rule, naming the field when there is one, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.notifications.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `notifications: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'notification' | 'notification_type' | 'notification_category'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `notifications: no ${subject}` });
}

export function noPermission(permission: string): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `notifications: the session lacks ${permission}` });
}
