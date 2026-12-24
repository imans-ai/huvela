/**
 * The typed errors of the governance area, named by `huvela.governance.errors.<rule>` so a screen can
 * say why and a test can assert it. Internal to the area.
 */
import { HuvelaError } from '../../kernel/errors';

/** The actor lacks the Host Permission (`no_permission`). */
export function noPermission(permission: string): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `governance: the session lacks ${permission}` });
}

/** A refused input or rule of a command, naming the field when there is one, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.governance.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `governance: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule: `governance.${rule}` },
  });
}

export function notFound(subject: 'data_subject_request' | 'consent' | 'incident_record' | 'ethics_referral'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `governance: no ${subject}` });
}
