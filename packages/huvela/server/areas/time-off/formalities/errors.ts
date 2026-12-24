/**
 * The typed errors of the `formalities` group, named by `huvela.time_off.formalities.errors.<rule>`.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.time_off.formalities.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `time-off formalities: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'time_off_formality' }, message: 'time-off formalities: no formality' });
}
