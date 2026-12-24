/**
 * The typed errors of the equipment group. A refused rule is named by
 * `huvela.assets.equipment.errors.<rule>` and, when it is about an input, names the field so a form
 * marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.assets.equipment.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `assets: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export type EquipmentSubject
  = | 'asset'
    | 'asset_type'
    | 'kit'
    | 'provision'
    | 'delivery'
    | 'custody'
    | 'return_due'
    | 'asset_request'
    | 'asset_occurrence'
    | 'employment_relationship'
    | 'work_location'
    | 'work_resource'
    | 'work_access'
    | 'access_review';

export function notFound(subject: EquipmentSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `assets: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `assets: needs ${permission}` });
}
