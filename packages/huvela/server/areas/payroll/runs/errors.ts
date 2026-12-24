/**
 * The typed errors of the `payroll` area. A refused rule is named by `huvela.payroll.errors.<rule>`
 * and, when it is about an input, names the field so a form marks it.
 */
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';

const KEY = 'huvela.payroll.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'unsupported' | 'not_found', rule: string, field: readonly string[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `payroll: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export type PayrollSubject
  = | 'payroll_run'
    | 'payroll_engagement'
    | 'payroll_entry'
    | 'late_input'
    | 'payroll_package'
    | 'employment_relationship'
    | 'pay_element'
    | 'payroll_input_mapping'
    | 'payroll_result_version'
    | 'payroll_statement_match'
    | 'payroll_variance'
    | 'payroll_statement'
    | 'payroll_statement_question';

export function notFound(subject: PayrollSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `payroll: no ${subject}` });
}
