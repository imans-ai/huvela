/**
 * Reference defaults of operation group `recurring` of the `pay` area, shipped the way the access
 * kernel documents: the payroll analyst records the recurring pay facts, so its profile gains
 * `huvela.pay.manage` and the class `payroll_restricted` with its two class Permissions (court
 * orders, Payees, loan contracts). The payroll approver, the payroll area's profile, already reads
 * them.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

const ANALYST = ['huvela.pay.manage', 'huvela.payroll_restricted.read', 'huvela.payroll_restricted.manage'];

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: ANALYST, dataClasses: ['payroll_restricted'] }),
].map(item => ({ ...item, key: `recurring.${item.key}` })));
