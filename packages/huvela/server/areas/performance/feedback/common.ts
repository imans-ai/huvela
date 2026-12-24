/**
 * What the files of operation group `feedback` share: the subject kinds of its records, the Host
 * Permissions it uses, its typed refusals and the pages its notifications and Inbox items open.
 * Internal to the group.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';

/**
 * Moderate reported Feedback: open the one reported item and decide it (a Grant covering its
 * author or recipient; never one's own).
 */
export const PERFORMANCE_MODERATE: PermissionCode = 'huvela.performance.moderate';

export const feedbackKind = defineSubjectKind('performance_feedback');
export const feedbackRequestKind = defineSubjectKind('performance_feedback_request');
export const feedbackInvitationKind = defineSubjectKind('performance_feedback_invitation');
export const feedbackReportKind = defineSubjectKind('performance_feedback_report');

/** The page of one's own Feedback (For me › Growth). */
export const MY_GROWTH_PAGE = '/huvela/me/growth';
/** The page of the requests a manager made about their reports (My team › Growth). */
export const TEAM_GROWTH_PAGE = '/huvela/team/growth';
/** The moderators' page. */
export const MODERATION_PAGE = '/huvela/performance/feedback';

/** A typed refusal of the group, naming the input field so that a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated' | 'no_access',
  rule: string,
  field: readonly (string | number)[] | null = null,
  params: Record<string, string | number> = {},
): HuvelaError {
  const i18nKey = `huvela.performance.feedback.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `performance feedback: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export type FeedbackSubject = 'performance_feedback' | 'performance_feedback_request' | 'performance_feedback_invitation';

/** Not found: the record does not exist or the viewer does not read it (its existence is not revealed). */
export function notFound(subject: FeedbackSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `performance feedback: no ${subject}` });
}

/** The Host Permission an operation needs, checked before anything else. */
export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission }, message: `performance feedback: ${permission} is required` });
}

/** Who acted, as stored in `*_by` columns. */
export function actorLabel(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}
