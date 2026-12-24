/**
 * What the hiring group declares (ADR 0013): the subject kinds of its records, the Host
 * Permissions its entry point checks, the pages its records link to, and its typed errors
 * (`huvela.journeys.hiring.errors.<rule>`, naming the field when a rule is about an input).
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

export const hiringCaseKind = defineSubjectKind('journeys_hiring_case');
export const collectionSectionKind = defineSubjectKind('journeys_collection_section');
export const kitDocumentKind = defineSubjectKind('journeys_kit_document');

export const HIRING_VIEW: PermissionCode = 'huvela.hiring.view';
export const HIRING_MANAGE: PermissionCode = 'huvela.hiring.manage';
/**
 * The pre-hire's own part in their hiring (ADR 0081): the one capability open to the `pre_hire`
 * Actor Stage, under the self rule only.
 */
export const HIRING_PARTICIPATE: PermissionCode = 'huvela.hiring.participate';

export const HIRING_PAGE = '/huvela/journeys/hiring';
export const casePage = (id: string) => `/huvela/journeys/hiring/${id}`;
export const MY_HIRING_PAGE = '/huvela/me/hiring';

/** What the hire is allowed to do through the participant facade (the Guest grant's list too). */
export const PARTICIPANT_CAPABILITIES = ['section.fill', 'document.upload', 'acceptance.accept'] as const;

const KEY = 'huvela.journeys.hiring.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `journeys.hiring: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export type HiringSubject = 'journeys_hiring_case' | 'journeys_collection_section' | 'journeys_kit_document' | 'employment_relationship';

export function notFound(subject: HiringSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `journeys.hiring: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `journeys.hiring: needs ${permission}` });
}
