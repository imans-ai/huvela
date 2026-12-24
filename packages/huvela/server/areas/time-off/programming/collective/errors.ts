/**
 * The typed errors of the Collective Absence and Blackout Period parts of operation group
 * `programming`. A refused rule is named by `huvela.time_off_collective.errors.<rule>` and, when it
 * is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.time_off_collective.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `time-off collective: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** A Collective Absence or a Blackout Period that is not in this Organization. */
export function notFound(subject: 'time_off_collective_absence' | 'time_off_blackout_period'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `time-off: no ${subject}` });
}
