/**
 * The typed errors of the worklist: routing rules, claim and assignment, Reply Templates. A
 * refused rule is named by `huvela.services.worklist.errors.<rule>` (the locale file
 * `services-worklist`) and, when it is about an input, names the field so a form marks it. A
 * request the viewer may not read stays `not_found`.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

/** The i18n prefix of the worklist's copy (`i18n/locales/<locale>/services-worklist.json`). */
export const WORKLIST_KEY = 'huvela.services.worklist';

export function refuseWork(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${WORKLIST_KEY}.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `services: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}
