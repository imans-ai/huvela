/**
 * What the offboarding group declares (ADR 0013): the subject kinds of its records, the Host
 * Permissions its entry point checks, the pages its records link to, and its typed errors
 * (`huvela.journeys.offboarding.errors.<rule>`, naming the field when a rule is about an input).
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

export const offboardingCaseKind = defineSubjectKind('journeys_offboarding_case');
export const noticeKind = defineSubjectKind('journeys_notice');
export const communicationKind = defineSubjectKind('journeys_communication');
export const assessmentKind = defineSubjectKind('journeys_assessment');
export const needToKnowKind = defineSubjectKind('journeys_need_to_know');
export const handoverItemKind = defineSubjectKind('journeys_handover_item');
export const exitConversationKind = defineSubjectKind('journeys_exit_conversation');
export const rehireNoteKind = defineSubjectKind('journeys_rehire_note');

/** A worker's or a manager's request to end a relationship (every Role holds it; the rule is who the requester is). */
export const OFFBOARDING_REQUEST: PermissionCode = 'huvela.offboarding.request';
export const OFFBOARDING_VIEW: PermissionCode = 'huvela.offboarding.view';
export const OFFBOARDING_MANAGE: PermissionCode = 'huvela.offboarding.manage';
/** Seeing a case before its Communication: with a Grant naming it, and only for members of its Need-to-know List. */
export const OFFBOARDING_UNDISCLOSED: PermissionCode = 'huvela.offboarding.undisclosed';
export const EXIT_INTERVIEWS_READ: PermissionCode = 'huvela.exit_interviews.read';
export const REHIRE_NOTES_READ: PermissionCode = 'huvela.rehire_notes.read';
export const REHIRE_NOTES_MANAGE: PermissionCode = 'huvela.rehire_notes.manage';

export const OFFBOARDING_PAGE = '/huvela/journeys/offboarding';
export const offboardingPage = (id: string) => `/huvela/journeys/offboarding/${id}`;
export const TEAM_JOURNEYS_PAGE = '/huvela/team/journeys';

/** The Origin area the termination Movement carries, with the case's id as its reference. */
export const ORIGIN_AREA = 'journeys';

const KEY = 'huvela.journeys.offboarding.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `journeys.offboarding: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export type OffboardingSubject = 'journeys_offboarding_case' | 'journeys_handover_item' | 'journeys_rehire_note' | 'employment_relationship' | 'person';

export function notFound(subject: OffboardingSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `journeys.offboarding: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `journeys.offboarding: needs ${permission}` });
}
