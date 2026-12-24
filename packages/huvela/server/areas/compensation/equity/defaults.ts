/**
 * Reference defaults of operation group `equity` of the `compensation` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: 'compensation.equity_analyst',
    labelKey: 'huvela.compensation.equity.profile',
    version: 1,
    capabilities: ['huvela.pay_equity.view', 'huvela.pay_equity.run', 'huvela.compensation.view', 'huvela.people.view', 'huvela.compensation.read'],
    dataClasses: ['directory', 'employment', 'compensation'],
  }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.pay_equity.view', 'huvela.pay_equity.run', 'huvela.pay_equity.outliers'] }),
].map(item => ({ ...item, key: `equity.${item.key}` })));
