/**
 * What every file of the `goals` area shares: its Host Permissions, the subject kinds of its
 * records and the typed refusals. Internal to the area; the other groups import it from here.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

/** One's own goals, one's reports' and the shared ones (employee and manager profiles). */
export const GOALS_USE: PermissionCode = 'huvela.goals.use';
/** Cycles, worklists and any non-confidential goal in the Grant's population (the Goals Steward). */
export const GOALS_MANAGE: PermissionCode = 'huvela.goals.manage';
export const GOALS_INDICATORS: PermissionCode = 'huvela.goals.indicators';
export const GOALS_EXPORT: PermissionCode = 'huvela.goals.export';
export const GOALS_CONFIGURE: PermissionCode = 'huvela.goals.configure';
/** Grant-only: reopen a sealed Goal Result. */
export const GOALS_REOPEN: PermissionCode = 'huvela.goals.reopen';
/** Grant-only: confidential goals in the Grant's population. */
export const GOALS_CONFIDENTIAL: PermissionCode = 'huvela.goals.confidential';

export const goalCycleKind = defineSubjectKind('goal_cycle');
export const goalPlanKind = defineSubjectKind('goal_plan');
export const goalKind = defineSubjectKind('goal');

/** The reference Access Profile Goals Steward, keyed by its module. */
export const GOALS_STEWARD_PROFILE = 'goals.steward';

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'not_found',
  rule: string,
  field: readonly (string | number)[] | null = null,
  params: Record<string, string | number> = {},
): HuvelaError {
  const i18nKey = `huvela.goals.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `goals: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

/** One refusal naming every field a form must mark; the first problem's rule is the message. */
export function refuseFields(problems: readonly { readonly path: readonly (string | number)[]; readonly rule: string }[]): HuvelaError {
  const [first] = problems;
  const rule = first?.rule ?? 'invalid_definition';
  return new HuvelaError('invalid_input', {
    i18nKey: `huvela.goals.errors.${rule}`,
    message: `goals: ${problems.map(item => item.rule).join(', ')}`,
    details: { issues: problems.map(item => ({ path: [...item.path], code: item.rule, message: `huvela.goals.errors.${item.rule}` })), rule },
  });
}

export function notFound(subject: 'goal_cycle' | 'goal' | 'goal_plan'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `goals: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `goals: ${permission} is required` });
}

/** The Host Permission a command needs, checked before anything else. */
export function requirePermission(ctx: { can(permission: PermissionCode): boolean }, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw noPermission(permission);
}
