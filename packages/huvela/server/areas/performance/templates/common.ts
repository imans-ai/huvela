/**
 * What every file of the `performance` area's spine (groups `templates`, `cycles` and `reviews`)
 * shares: its Host Permissions, the subject kinds of its records, the typed refusals, texts per
 * locale and the actor's label. Internal to the area; the groups re-export what callers need.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';

/** Read cycles, reviews and their progress for the people a Grant covers (HR). */
export const PERFORMANCE_VIEW: PermissionCode = 'huvela.performance.view';
/** Launch and run review cycles, return a submission, release for a Reviewing Manager (HR). */
export const PERFORMANCE_MANAGE: PermissionCode = 'huvela.performance.manage';
/** Review Templates and Rating Scales. */
export const PERFORMANCE_CONFIGURE: PermissionCode = 'huvela.performance.configure';
export const PERFORMANCE_ADVERSE_IMPACT_READ: PermissionCode = 'huvela.performance.adverse_impact_read';
/**
 * Take part in reviews: write one's own forms, read one's own review, and, as Reviewing Manager,
 * write the Conclusion and release (everyone's; the self, reporting-line and Involvement Rules).
 */
export const PERFORMANCE_PARTICIPATE: PermissionCode = 'huvela.performance.participate';

export const templateKind = defineSubjectKind('performance_template');
export const ratingScaleKind = defineSubjectKind('performance_rating_scale');
export const cycleKind = defineSubjectKind('performance_cycle');
export const reviewKind = defineSubjectKind('performance_review');
export const raterKind = defineSubjectKind('performance_rater');
export const programmeKind = defineSubjectKind('performance_programme');

/** The Involvement Rule of a Reviewing Manager over the reviews they conduct (ADR 0104). */
export const REVIEWING_MANAGER_RULE = 'performance.reviewing_manager';

export type { LocalizedText } from './domain/localized-text';

/** The locales copy and frozen forms are written in, the default first. */
export const LOCALES = ['pt-br', 'en', 'es'] as const;

/** Who did something, as stored in `*_by` columns. */
export function actorLabel(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated' | 'no_access',
  rule: string,
  field: readonly (string | number)[] | null = null,
  params: Record<string, string | number> = {},
): HuvelaError {
  const i18nKey = `huvela.performance.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `performance: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export type PerformanceSubject = 'performance_template' | 'performance_rating_scale' | 'performance_cycle' | 'performance_review' | 'performance_rater' | 'performance_programme' | 'performance_calibration_session';

export function notFound(subject: PerformanceSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `performance: no ${subject}` });
}

/** The Host Permission an operation needs, checked before anything else. */
export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission }, message: `performance: ${permission} is required` });
}
