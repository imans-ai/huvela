/**
 * The typed errors of the privacy module, named by `huvela.privacy.errors.<rule>` so a screen can say
 * why and a test can assert it. Internal to the module.
 */
import { HuvelaError } from '../errors';

/** The actor lacks the Host Permission (`no_permission`). */
export function noPermission(permission: string): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `privacy: the session lacks ${permission}` });
}

/** A refused input or rule of a command, naming the field when there is one, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.privacy.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `privacy: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule: `privacy.${rule}` },
  });
}

export function notFound(subject: 'legal_hold' | 'disposal_batch' | 'retention_state' | 'legal_entity' | 'activity'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `privacy: no ${subject}` });
}
