/**
 * The typed errors of the `recognition` area. A refused rule is named by
 * `huvela.recognition.errors.<rule>` and, when it is about an input, names the field so a form marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../kernel/errors';

const KEY = 'huvela.recognition.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `recognition: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** A Recognition the viewer may not see is not found, whatever the reason, so the answer never tells why. */
export function notFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'recognition' }, message: 'recognition: not found' });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `recognition: needs ${permission}` });
}

/** The viewer sees the Recognition but has no part in it that allows the act (not its author, not a recipient). */
export function notYours(rule: 'not_author' | 'not_recipient' | 'not_linked'): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.${rule}`, params: {}, message: `recognition: ${rule}`, details: { rule } });
}
