/**
 * The typed errors of the Read Confirmation. A refused rule is named by
 * `huvela.intranet.announcements.errors.<rule>` and, when it is about an input, names the field so
 * a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.intranet.announcements.errors';

export function refuseConfirmation(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `intranet: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** The actor holds the Host Permission but the fixed projection does not reach this record. */
export function outsideFollowUp(rule: 'not_a_publisher' | 'not_your_report' | 'not_your_request' | 'not_your_attestation' | 'not_the_attester' | 'not_for_yourself'): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: `${KEY}.${rule}`, params: {}, message: `intranet: ${rule}`, details: { rule } });
}
