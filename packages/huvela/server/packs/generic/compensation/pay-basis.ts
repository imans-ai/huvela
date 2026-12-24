/**
 * The `generic` Country Pack's implementation of the `compensation.payBasis` port: it proposes no
 * monthly divisor (the Organization enters one where a structure needs it) and assumes twelve
 * payments a year unless the structure says otherwise (Portugal: fourteen, set by the
 * Organization).
 */
import { implementPort } from '../../../kernel/country/ports';
import { type PayBasisPort, payBasisPort } from '../../../areas/compensation/ports';
import { generic } from '../pack';

const payBasis: PayBasisPort = {
  monthlyDivisor: () => null,
  paymentsPerYear: () => 12,
};

export const genericPayBasis = implementPort(generic, payBasisPort, payBasis);
