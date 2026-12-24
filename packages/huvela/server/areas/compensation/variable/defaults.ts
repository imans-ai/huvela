/**
 * Reference defaults of operation group `variable` of the `compensation` area: `null`, or `{ items
 * }` as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'manager', version: 1, capabilities: ['huvela.variable_pay.nominate'] }),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: ['huvela.variable_pay.deliver'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.variable_pay.manage', 'huvela.variable_pay.classify', 'huvela.variable_pay.deliver', 'huvela.variable_pay.nominate', 'huvela.compensation.export'] }),
].map(item => ({ ...item, key: `variable.${item.key}` })));
