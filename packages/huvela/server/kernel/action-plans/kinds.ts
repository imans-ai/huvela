/**
 * The subject kinds of the `action-plans` kernel module's records (ADR 0013), registered from its
 * composition file, and the helpers its commands share: typed refusals and "not found".
 */
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import { defineSubjectKind } from '../ids';

export const actionPlanKind = defineSubjectKind('action_plan');
export const actionPlanActionKind = defineSubjectKind('action_plan_action');

/** The area name the module opens its Checklists under. */
export const MODULE = 'action-plans';

/** A typed refusal whose copy is `huvela.action_plans.errors.<rule>`. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'unsupported', rule: string, field: string | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.action_plans.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `action-plans: ${rule}`,
    details: field ? { rule: `action-plans.${rule}`, issues: [{ path: field.split('.'), code: rule, message: i18nKey }] } : { rule: `action-plans.${rule}` },
  });
}

export const notFound = (subject: 'action_plan' | 'action_plan_action' = 'action_plan') =>
  new HuvelaError('not_found', { params: { subject }, message: `action-plans: no ${subject}` });

/** The Host User acting, or the one a machine principal acts as. */
export const actorUserId = (ctx: OperationContext): string | null =>
  (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null);
