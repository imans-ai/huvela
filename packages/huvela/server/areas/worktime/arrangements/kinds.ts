/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, the
 * group's refusal helper and the day "today" means for its reads.
 */
import { HuvelaError } from '../../../kernel/errors';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const scheduleKind = defineSubjectKind('worktime_schedule');
export const shiftTemplateKind = defineSubjectKind('worktime_shift_template');
export const crewKind = defineSubjectKind('worktime_crew');

const KEY = 'huvela.worktime.arrangements.errors';

/** A refusal with its copy key, the fields it is about and its parameters. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'not_found', rule: string, field: readonly (string | number)[] | null = null, params: Record<string, string | number> = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `worktime: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** "Today" for lists and the default date of reads: the UTC date, as access decides authority. */
export const worktimeToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
