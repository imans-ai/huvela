/**
 * What the `climate` area's files share: its Host Permissions, the subject kinds of its design
 * records, the typed refusals, "today" and the actor's label. Internal to the area.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

/** Surveys, Series, Rounds and their progress (the HR generalist's and the listening owner's). */
export const CLIMATE_VIEW: PermissionCode = 'huvela.climate.view';
/** Design Surveys, keep the Question Bank, open and close Rounds (the listening owner's). */
export const CLIMATE_MANAGE: PermissionCode = 'huvela.climate.manage';
export const CLIMATE_RESULTS_READ: PermissionCode = 'huvela.climate_results.read';
export const CLIMATE_RESULTS_EXPORT: PermissionCode = 'huvela.climate_results.export';
export const CLIMATE_PLANS_MANAGE: PermissionCode = 'huvela.climate_plans.manage';

/** The listening owner's reference Access Profile. */
export const LISTENING_OWNER_PROFILE = 'climate.listening_owner';

export const surveyKind = defineSubjectKind('climate_survey');
export const bankItemKind = defineSubjectKind('climate_bank_item');

/** The locales a Survey may be written in: the product's. */
export const SURVEY_LOCALES = ['pt-br', 'en', 'es'] as const;
export type SurveyLocale = (typeof SURVEY_LOCALES)[number];

/** A text per locale. */
export type LocalizedText = Readonly<Record<string, string>>;

/** "Today" for the area: the UTC date (Rounds and windows run on instants; a date is only a label). */
export const climateToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** Who saved something, as stored in `saved_by` and its siblings. */
export function actorLabel(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

const KEY = 'huvela.climate.errors';

/** A typed refusal named `huvela.climate.errors.<rule>`; about an input, it names the field so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly (string | number)[] | null = null,
  params: ErrorParams = {},
): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `climate: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** A refusal listing every problem of a document, each on its path (a Survey that cannot be published). */
export function refuseAll(rule: string, issues: readonly { path: readonly (string | number)[]; code: string }[]): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError('invalid_input', {
    i18nKey,
    message: `climate: ${rule}`,
    details: { rule, issues: issues.map(issue => ({ path: [...issue.path], code: issue.code, message: `${KEY}.${issue.code}` })) },
  });
}

export type ClimateSubject = 'climate_survey' | 'climate_bank_item' | 'climate_round' | 'climate_series';

export function notFound(subject: ClimateSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `climate: no ${subject}` });
}

/** The Host Permission a command or read needs, checked before anything else. */
export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission }, message: `climate: ${permission} is required` });
}
