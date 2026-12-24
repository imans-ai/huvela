/**
 * The typed errors of the `movements/engine` group. A refused rule is named by
 * `huvela.people.movements_engine.errors.<rule>` and, when it is about an input, names the field so
 * a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../../kernel/errors';

const KEY = 'huvela.people.movements_engine.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'unsupported', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `people movements: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function movementNotFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'movement' }, message: 'people movements: no movement' });
}
