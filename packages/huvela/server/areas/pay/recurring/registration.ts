/**
 * What the group registers at boot, called from its composition file (the fact group itself is
 * registered there, with the `people` area's registry): its subject kind and the capability every
 * write the group makes about a person goes through.
 *
 * - `huvela.pay.manage`: a Grant only (the payroll analyst records recurring lines, authorisations,
 *   Payees, oppositions and tax facts; a manager reaches nothing of pay). The person's own reads go
 *   through the base group's `huvela.pay.view_own`.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { recurringElementKind } from './kinds';

export function registerPayRecurring(): void {
  subjectKinds.register(recurringElementKind, 'pay');
  registerCapability('huvela.pay.manage', { owner: 'pay', self: 'none', manager: 'none' });
}
