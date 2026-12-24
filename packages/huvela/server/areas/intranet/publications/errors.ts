/**
 * The typed errors of the intranet's Spaces, Publications and feed. A refused rule is named by
 * `huvela.intranet.publications.errors.<rule>` and, when it is about an input, names the field so
 * a form marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.intranet.publications.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `intranet: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export type IntranetSubject = 'space' | 'issuer' | 'publication' | 'unit' | 'legal_entity' | 'establishment' | 'space_request' | 'join_request' | 'moderation_access';

export function notFound(subject: IntranetSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `intranet: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `intranet: needs ${permission}` });
}

/** The actor holds the Host Permission but no authority over this Issuer or Space. */
export function noAuthority(rule: 'issuer_not_covered' | 'not_space_owner' | 'not_author'): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.${rule}`, params: {}, message: `intranet: ${rule}`, details: { rule } });
}
