/**
 * What every file of the `assessments` area shares: its Host Permissions, the subject kinds of its
 * records, the typed refusals, "today" and the actor's label. Internal to the area.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../kernel/time';

/** Take, keep, share and delete one's own results, and read what others shared (the employee's). */
export const ASSESSMENTS_USE: PermissionCode = 'huvela.assessments.use';
/** Instruments, rights, translation reviews, campaigns and professionals (the administrator's). */
export const ASSESSMENTS_MANAGE: PermissionCode = 'huvela.assessments.manage';
/** The professional's: classifications, Feedback Sessions, releasing results, external results. */
export const ASSESSMENTS_APPLY: PermissionCode = 'huvela.assessments.apply';

export const instrumentKind = defineSubjectKind('assessment_instrument');
export const campaignKind = defineSubjectKind('assessment_campaign');
export const applicationKind = defineSubjectKind('assessment_application');
export const resultKind = defineSubjectKind('assessment_result');
export const shareKind = defineSubjectKind('assessment_share');
export const professionalKind = defineSubjectKind('assessment_professional');

/** The Involvement Rules through which a result is read by someone other than its Person (registration). */
export const SHARE_RULE = 'assessments.result_share';
export const PROFESSIONAL_RESULT_RULE = 'assessments.result_professional';
export const PROFESSIONAL_APPLICATION_RULE = 'assessments.application_professional';

/** The locales the product's copy and the shipped instrument are written in. */
export const LOCALES = ['pt-br', 'en', 'es'] as const;

/**
 * "Today" for the area: the UTC date. Applications and shares are the Person's own and run on the
 * Organization's calendar days, not a Legal Entity's.
 */
export const assessmentsToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** Who recorded something, as stored in `recorded_by` and its siblings. */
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
  const i18nKey = `huvela.assessments.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `assessments: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export function notFound(subject: 'assessment_instrument' | 'assessment_application' | 'assessment_result' | 'assessment_share' | 'assessment_professional' | 'assessment_campaign'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `assessments: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `assessments: ${permission} is required` });
}

/** The Host Permission a command needs, checked before anything else. */
export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw noPermission(permission);
}
