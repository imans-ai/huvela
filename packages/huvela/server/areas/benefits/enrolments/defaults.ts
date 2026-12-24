/**
 * Reference defaults of operation group `enrolments` of the `benefits` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { BENEFITS_ANALYST_PROFILE, MANAGE, VIEW } from '../shared';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: BENEFITS_ANALYST_PROFILE,
    version: 1,
    labelKey: 'huvela.benefits.analyst_profile',
    capabilities: [VIEW, MANAGE, 'huvela.obligations.view', 'huvela.payroll_financial.read'],
    dataClasses: ['directory', 'employment', 'personal_identity', 'payroll_financial'],
  }),
].map(item => ({ ...item, key: `enrolments.${item.key}` })));
