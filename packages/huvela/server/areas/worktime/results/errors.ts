/**
 * The `results` group's refusals: each with its copy key under `huvela.worktime.results.errors`, the
 * fields it is about and its parameters.
 */
import { HuvelaError } from '../../../kernel/errors';

const KEY = 'huvela.worktime.results.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'not_found', rule: string, field: readonly (string | number)[] | null = null, params: Record<string, string | number> = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `worktime results: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}
