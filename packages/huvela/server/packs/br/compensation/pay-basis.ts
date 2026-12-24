/**
 * The `br` Country Pack's implementation of the `compensation.payBasis` port: the monthly divisor
 * proposed for a full-time week is five times the weekly hours (220 for 44 hours, 200 for 40),
 * which the Organization confirms on the structure; a year holds thirteen salary payments (twelve
 * and the 13th). The vacation premium is not a payment of the salary and is added by annualisation,
 * never here.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type PayBasisPort, payBasisPort } from '../../../areas/compensation/ports';
import { br } from '../pack';

const DECIMAL = /^\d+(\.\d+)?$/;

const payBasis: PayBasisPort = {
  monthlyDivisor(weeklyHours: string) {
    if (!DECIMAL.test(weeklyHours)) return null;
    const [whole = '0', fraction = ''] = weeklyHours.split('.');
    const tenths = Number(whole) * 10 + Number((fraction + '0').slice(0, 1));
    const divisor = tenths * 5;
    return divisor % 10 === 0 ? String(divisor / 10) : `${Math.floor(divisor / 10)}.${divisor % 10}`;
  },
  paymentsPerYear: () => 13,
};

/** The divisor 220 for 44 hours, and thirteen payments a year. */
export const brPayBasis = implementPort(br, payBasisPort, payBasis, { level: 'partial', notes: ['huvela.pack.br.compensation.notes.divisor_proposal'] });
