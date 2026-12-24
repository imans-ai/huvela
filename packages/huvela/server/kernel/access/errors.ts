/**
 * The typed errors of the access module. A refused access names the rule that refused it, so the
 * screen can say why and a test can assert it. Internal to the module.
 */
import { HuvelaError } from '../errors';

/** A refusal of the access rule (`no_access`), named by `huvela.access.errors.<rule>`. */
export function noAccess(rule: string, params: Record<string, string> = {}): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `huvela.access.errors.${rule}`, params, details: { rule: `access.${rule}` }, message: `access: ${rule}` });
}

/** The actor lacks the Host Permission (`no_permission`). */
export function noPermission(permission: string): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `access: the session lacks ${permission}` });
}

/** A refused input or rule of a command, naming the field when there is one, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.access.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `access: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'access_profile' | 'access_grant' | 'person_user_link' | 'person' | 'persona'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `access: no ${subject}` });
}
