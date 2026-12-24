/**
 * What every file of the `reviews` group shares: the subject kinds of its records, the Host
 * Permissions its commands ask, the reference profile a review issues, the typed refusals that name
 * a field, and text helpers. Internal to the group.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const reviewKind = defineSubjectKind('compensation_review');
export const participantKind = defineSubjectKind('compensation_review_participant');
export const packageKind = defineSubjectKind('compensation_review_package');
export const sheetKind = defineSubjectKind('compensation_review_sheet');
export const payReviewRequestKind = defineSubjectKind('compensation_pay_review_request');

/** Set up, preview, calibrate, package and read reviews (the specialist's page). */
export const MANAGE: PermissionCode = 'huvela.pay_reviews.manage';
/** Launch, rebudget, reassign, close and cancel. */
export const LAUNCH: PermissionCode = 'huvela.pay_reviews.launch';
/** Release outcomes. */
export const RELEASE: PermissionCode = 'huvela.pay_reviews.release';
/** Plan on a worksheet (a planner's area Grant). */
export const PLAN: PermissionCode = 'huvela.pay_reviews.plan';
/** File a Pay-review Request about a report (the people area's Permission). */
export const REQUEST: PermissionCode = 'huvela.movements.request';

/** The reference profile a launch issues to each planner, temporary and bound to the review (ADR 0061). */
export const PLANNER_PROFILE = 'compensation.compensation_planner';
/** The population kind of the planners' Grants: the rows of a planner's subtree in one review. */
export const REVIEW_ASSIGNMENT = 'compensation.review_assignment';

/** "Today" for a review: the UTC date, as for structures (a review spans entities and time zones). */
export const reviewToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly string[] | null,
  params: Record<string, string> = {},
): HuvelaError {
  const i18nKey = `huvela.compensation.reviews.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `compensation: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export function notFound(subject: string): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `compensation: no ${subject}` });
}

export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission }, message: `compensation: ${permission} is required` });
}

/** Trims an optional text; empty becomes `null`. */
export function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? '';
  return text.length === 0 ? null : text;
}

/** Trims a required text; an empty one is refused. */
export function requiredText(value: string | null | undefined, field: string, longest = 2000): string {
  const text = optionalText(value);
  if (text === null) throw refuse('invalid_input', 'required', [field]);
  if (text.length > longest) throw refuse('invalid_input', 'too_long', [field]);
  return text;
}

/** Who did it, as the tables record it: the Host User id, or the job's principal. */
export const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? 'system');
