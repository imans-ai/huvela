/**
 * What every file of the `positions` group shares: the subject kind of a Position, its typed
 * refusals and the copy keys they carry. Internal to the group.
 */
import { HuvelaError } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

export const orgPositionKind = defineSubjectKind('org_position');

export const POSITIONS_KEY = 'huvela.org.positions';

/** A typed refusal that names the input field, so a form marks it. */
export function refusePosition(
  code: 'invalid_input' | 'domain_rule_violated',
  rule: string,
  field: readonly string[] | null,
  params: Record<string, string> = {},
): HuvelaError {
  const i18nKey = `${POSITIONS_KEY}.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `org: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

export function positionNotFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'org_position' }, message: 'org: no org_position' });
}
