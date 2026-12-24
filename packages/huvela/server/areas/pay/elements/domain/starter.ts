/**
 * The core starter elements every Organization may add in one step, whatever its countries: the few
 * elements the `pay` and `people` Input Sources map facts to (base pay segments, unpaid days), plus
 * the usual one-off entries. They carry no classification; a pack's starter set classifies them for
 * its countries and adds its own.
 */
import type { ElementShape } from './elements';

export type CoreStarter = Omit<ElementShape, 'names'> & { readonly labelKey: string };

const KEY = 'huvela.pay.elements.starter';

const starter = (code: string, rest: Omit<CoreStarter, 'code' | 'labelKey'>): CoreStarter => ({ code, labelKey: `${KEY}.${code}`, ...rest });

export const CORE_STARTER: readonly CoreStarter[] = [
  starter('base_salary', { kind: 'earning', inputUnit: 'days', calculationKinds: [], recurrence: 'recurring', changeChannel: 'movement', fixedPay: true }),
  starter('unpaid_absence', { kind: 'deduction', inputUnit: 'days', calculationKinds: [], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('overtime', { kind: 'earning', inputUnit: 'hours', calculationKinds: [], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('bonus', { kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount', 'rate_of_base'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('commission', { kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('salary_advance', { kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount', 'rate_of_base'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('advance_recovery', { kind: 'deduction', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'both', changeChannel: 'command', fixedPay: false }),
  starter('expense_reimbursement', { kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount', 'quantity_times_unit'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('other_earning', { kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount', 'quantity_times_unit'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
  starter('other_deduction', { kind: 'deduction', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false }),
];
