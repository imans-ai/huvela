/**
 * The typed errors of the `absences` group. A refused rule is named by
 * `huvela.time_off.absences.errors.<rule>` and, when it is about an input, names the field so a
 * form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.time_off.absences.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'version_conflict', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `time-off: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'absence' | 'relationship'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `time-off: no ${subject}` });
}
