/** What the `handoff` group's files share: refusals with their copy keys. Internal to the group. */
import { HuvelaError } from '../../../kernel/errors';

/** A refusal with its copy key under `huvela.worktime.handoff.errors`, naming the field when there is one. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'not_found', rule: string, field: string | null = null): HuvelaError {
  const i18nKey = `huvela.worktime.handoff.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    message: `worktime handoff: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}
