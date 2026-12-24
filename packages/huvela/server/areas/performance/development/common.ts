/**
 * What every file of operation group `development` shares: the subject kinds of its records, the
 * mentor's Involvement Rule, its pages, its typed refusals, today as it reads it, and the audit
 * subject of a plan. Internal to the group.
 */
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { refuse as refuseIn } from '../templates/common';
import type { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

export const planKind = defineSubjectKind('performance_development_plan');
export const actionKind = defineSubjectKind('performance_development_action');

/**
 * The Involvement Rule of a named mentor: a mentor reads the actions they own and the objective
 * each serves, nothing else of the plan.
 */
export const DEVELOPMENT_MENTOR_RULE = 'performance.development_mentor';

/** The classes a mentor reads through the Involvement Rule. */
export const DEVELOPMENT_MENTOR_CLASSES = ['directory', 'performance'] as const;

export const MY_PLAN_PAGE = '/huvela/me/growth/plan';
export const TEAM_GROWTH_PAGE = '/huvela/team/growth';

/** The longest title, objective text, note and link. */
export const TITLE_LIMIT = 200;
export const TEXT_LIMIT = 4_000;
export const LINK_LIMIT = 2_000;

export type PlanRow = typeof performanceDevelopmentPlan.$inferSelect;
export type ObjectiveRow = typeof performanceDevelopmentObjective.$inferSelect;
export type ActionRow = typeof performanceDevelopmentAction.$inferSelect;

export type DevelopmentSubject = 'performance_development_plan' | 'performance_development_objective' | 'performance_development_action';

export function notFound(subject: DevelopmentSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `performance: no ${subject}` });
}

/** A typed refusal under `huvela.performance.errors.development.<rule>`. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated' | 'no_access',
  rule: string,
  field: readonly (string | number)[] | null = null,
  params: Record<string, string | number> = {},
): HuvelaError {
  return refuseIn(code, `development.${rule}`, field, params);
}

/** Today as the group reads it: the reporting line and overdue marks follow the present. */
export const developmentToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** The audit subject of a plan: its Person and the relationship it is placed under. */
export function planSubject(row: Pick<PlanRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) {
  return { kind: planKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId };
}

/** A trimmed text within a limit, or a refusal naming the field. */
export function textOf(value: unknown, field: string, limit: number, options: { required?: boolean } = {}): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > limit) throw refuse('invalid_input', 'text_too_long', [field], { max: limit });
  if (text.length === 0) {
    if (options.required) throw refuse('invalid_input', 'text_required', [field]);
    return null;
  }
  return text;
}

/** A link: an absolute `https` or `http` address, or none. */
export function linkOf(value: unknown): string | null {
  const text = textOf(value, 'link', LINK_LIMIT);
  if (text === null) return null;
  if (!/^https?:\/\/\S+$/i.test(text)) throw refuse('invalid_input', 'link_invalid', ['link']);
  return text;
}
