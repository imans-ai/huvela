/**
 * The typed errors of moderation. A refused rule is named by
 * `huvela.intranet.moderation.errors.<rule>` and, when it is about an input, names the field so a
 * form marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.intranet.moderation.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `intranet: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule, ...params },
  });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `intranet: needs ${permission}` });
}

/** The actor holds the Permission but may not decide this case, or is not its author. */
export function notAllowed(rule: string): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.${rule}`, params: {}, message: `intranet: ${rule}`, details: { rule } });
}

export function notFound(subject: 'moderation_case' | 'publishing_restriction' | 'target'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `intranet: no ${subject}` });
}
