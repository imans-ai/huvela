/**
 * The subject kinds of the tasks module's records (ADR 0013), registered from its composition file,
 * and the helpers its commands share: typed refusals, the actor's Host User and "not found".
 */
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import { defineSubjectKind } from '../ids';

export const taskTemplateVersionKind = defineSubjectKind('task_template_version');
export const taskListKind = defineSubjectKind('task_list');
export const taskKind = defineSubjectKind('task');

/** A typed refusal whose copy is `huvela.tasks.errors.<rule>`. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: string | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.tasks.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `tasks: ${rule}`,
    details: field ? { rule: `tasks.${rule}`, issues: [{ path: field.split('.'), code: rule, message: i18nKey }] } : { rule: `tasks.${rule}` },
  });
}

export const notFound = (subject: 'task' | 'task_list' | 'task_template_version' = 'task') =>
  new HuvelaError('not_found', { params: { subject }, message: `tasks: no ${subject}` });

/** The Host User acting, or the one a machine principal acts as. */
export const actorUserId = (ctx: OperationContext): string | null =>
  (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null);
