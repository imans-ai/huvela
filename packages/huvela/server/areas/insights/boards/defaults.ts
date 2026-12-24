import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: ['huvela.insights.view'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.insights.view'] }),
]);
