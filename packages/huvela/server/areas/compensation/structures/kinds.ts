/**
 * What every file of the `structures` group shares: the subject kinds of its records, the typed
 * refusals that name a field, "today" and text helpers. Internal to the group.
 */
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const payGradeKind = defineSubjectKind('compensation_pay_grade');
export const jobGradeMappingKind = defineSubjectKind('compensation_job_grade_mapping');
export const payPlanKind = defineSubjectKind('compensation_pay_plan');
export const payStructureKind = defineSubjectKind('compensation_pay_structure');
export const payStructureDraftKind = defineSubjectKind('compensation_pay_structure_draft');
export const offCycleChangeKind = defineSubjectKind('compensation_off_cycle_change');

/**
 * "Today" for structures: the UTC date. Grades and structures belong to the Organization, so no
 * single time zone applies (as for the `org` structure). A person's reads use their own dates.
 */
export const compensationToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly string[] | null,
  params: Record<string, string> = {},
): HuvelaError {
  const i18nKey = `huvela.compensation.structures.errors.${rule}`;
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

/** Whether a record with active dates is active on a date. */
export const activeOn = (row: { activeFrom: LocalDate; activeUntil: LocalDate | null }, on: LocalDate): boolean =>
  row.activeFrom <= on && (row.activeUntil === null || on < row.activeUntil);
