/**
 * What every file of the `competencies` area shares: the subject kinds of its records, the Catalog
 * Kind of competency groups, the typed refusals, "today", the actor's label and localized-text
 * cleaning. Internal to the area.
 */
import { catalogStarterItems, defineCatalogKind } from '../../kernel/catalog';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../kernel/time';
import type { LocalizedText } from './schema';

export const competencyKind = defineSubjectKind('competency');
export const proficiencyScaleKind = defineSubjectKind('proficiency_scale');
export const competencyProfileKind = defineSubjectKind('competency_profile');
export const competencyAssessmentKind = defineSubjectKind('competency_assessment');

/**
 * The Permission an assessed level and an Observation are read under; the self and reporting-line
 * rules reach it with the classes `performance` and `development` released (registration). The
 * person's own declarations, labels and responses are written under it, through the self rule only.
 */
export const STANDING_CAPABILITY = 'huvela.competencies.view';

/** The group a competency is filed under (values, behavioural, technical, leadership, or the Organization's own). */
export const competencyGroup = defineCatalogKind({ key: 'competencies.group', labelKey: 'huvela.competencies.groups.kind' });

/** The starter groups, in the order a form offers them. */
export const GROUP_STARTERS = ['values', 'behavioural', 'technical', 'leadership'] as const;

/**
 * The starter groups as reference defaults. Each insert leaves a code the Organization holds alone,
 * so the demo runs them too and loads where the defaults were not applied first (a test).
 */
export const groupStarterItems = catalogStarterItems(competencyGroup, GROUP_STARTERS.map(code => ({ code, labelKey: `huvela.competencies.groups.${code}` })));

/**
 * "Today" for the library: the UTC date. Competencies and profiles belong to the Organization, not
 * to one Legal Entity (the structure module reads Jobs the same way).
 */
export const competenciesToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** Who recorded something, as stored in `published_by` and `recorded_by`. */
export function actorLabel(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly (string | number)[] | null,
  params: Record<string, string> = {},
): HuvelaError {
  const i18nKey = `huvela.competencies.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `competencies: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export function notFound(subject: 'competency' | 'proficiency_scale' | 'competency_profile' | 'employment_relationship' | 'competency_assessment' | 'job'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `competencies: no ${subject}` });
}

/** Trims every locale's text and drops empty ones; refused when `required` and nothing is left. */
export function cleanText(text: LocalizedText | null | undefined, field: readonly (string | number)[], required: boolean): LocalizedText {
  const cleaned: Record<string, string> = {};
  for (const [locale, value] of Object.entries(text ?? {})) {
    const trimmed = value.trim();
    if (trimmed !== '') cleaned[locale.toLowerCase()] = trimmed;
  }
  if (required && Object.keys(cleaned).length === 0) throw refuse('invalid_input', 'required', field);
  return cleaned;
}

/** A code as stored: trimmed, uppercased, letters, digits, `.`, `-` and `_` only. */
export function recordCode(value: string, field = 'code'): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code)) throw refuse('invalid_input', 'code_format', [field]);
  return code;
}

/** A scale family code: lowercase letters, digits and `-`. */
export function familyCode(value: string): string {
  const code = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(code)) throw refuse('invalid_input', 'family_format', ['family']);
  return code;
}
