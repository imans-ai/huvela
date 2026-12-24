/**
 * What every file of the `structure` group shares: the subject kinds of its records, the Catalog
 * Kind of unit types, the typed refusals, "today" and the questions to the usage port. Internal to
 * the group.
 */
import { defineCatalogKind } from '../../../kernel/catalog';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { type UsageFinding, type UsageSubject, orgUsageAnswers } from './ports';

export const orgUnitKind = defineSubjectKind('org_unit');
export const orgJobKind = defineSubjectKind('org_job');
export const orgCostCentreKind = defineSubjectKind('org_cost_centre');

/** The type label of a unit (company, division, department, team, or the Organization's own). */
export const unitType = defineCatalogKind({ key: 'org.unit_type', labelKey: 'huvela.org.structure.unit_types.kind' });

/**
 * The education levels a job description may require: an Organization's Catalog with starter items.
 * Not a person's education level (`people.education_level`, with the official tables), which
 * describes a person, not a Job.
 */
export const jobEducationLevel = defineCatalogKind({ key: 'org.education_level', labelKey: 'huvela.org.structure.education_levels.kind' });

/**
 * The Organization's Company Values: the one list of them, declared by `org` because competencies
 * may reference a value before `recognition` exists. Organization Items only, with no starter
 * items: a value is the Organization's own words.
 */
export const companyValue = defineCatalogKind({
  key: 'org.company_value',
  labelKey: 'huvela.org.structure.company_values.kind',
  descriptionKey: 'huvela.org.structure.company_values.description',
});

/**
 * "Today" for the structure: the UTC date. Units, Jobs and Cost Centres belong to the Organization,
 * not to one Legal Entity, so no single time zone applies (the access kernel reads authority the
 * same way).
 */
export const structureToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly string[] | null,
  params: Record<string, string> = {},
): HuvelaError {
  const i18nKey = rule.startsWith('huvela.') ? rule : `huvela.org.structure.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `org: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export function notFound(subject: 'org_unit' | 'org_job' | 'org_cost_centre'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `org: no ${subject}` });
}

/** Trims a required text; an empty one is refused. */
export function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (text.length === 0) throw refuse('invalid_input', 'required', [field]);
  return text;
}

/** Trims an optional text; empty becomes `null`. */
export function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? '';
  return text.length === 0 ? null : text;
}

/** A code as stored: trimmed, uppercased, letters, digits, `.`, `-` and `_` only. */
export function recordCode(value: string, field = 'code'): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code)) throw refuse('invalid_input', 'code_format', [field]);
  return code;
}

/** What points at the records on or after `after`, from every registered answer. */
export async function usageOf(ctx: OperationContext, subject: UsageSubject, ids: readonly Id[], after: LocalDate): Promise<UsageFinding[]> {
  if (ids.length === 0) return [];
  const findings: UsageFinding[] = [];
  for (const answer of orgUsageAnswers()) findings.push(...await answer(ctx, { subject, ids, after }));
  return findings.filter(finding => finding.count > 0);
}

/** Refuses when anything points at the record on or after `after`, naming what does. */
export async function refuseWhileUsed(ctx: OperationContext, subject: UsageSubject, id: Id, after: LocalDate): Promise<void> {
  const findings = (await usageOf(ctx, subject, [id], after)).filter(finding => finding.id === id);
  if (findings.length === 0) return;
  const total = findings.reduce((sum, finding) => sum + finding.count, 0);
  throw new HuvelaError('domain_rule_violated', {
    i18nKey: `huvela.org.structure.errors.${subject}_in_use`,
    params: { count: String(total), on: after },
    message: `org: the ${subject} is in use on or after ${after}`,
    details: { rule: `${subject}_in_use`, usage: findings.map(finding => ({ labelKey: finding.labelKey, count: finding.count })) },
  });
}
