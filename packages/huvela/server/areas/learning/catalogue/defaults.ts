/**
 * Reference defaults of operation group `catalogue` of the `learning` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const LEARNING_ADMINISTRATOR_PROFILE = 'learning.administrator';

export const defaults = defineDefaults([
  defineReferenceProfile({ key: LEARNING_ADMINISTRATOR_PROFILE, labelKey: 'huvela.learning.profiles.administrator', version: 1,
    capabilities: ['huvela.learning.view', 'huvela.learning.manage', 'huvela.learning.record', 'huvela.learning.compliance', 'huvela.learning.exempt', 'huvela.learning.correct', 'huvela.learning.recognise'],
    dataClasses: ['development', 'directory', 'employment'],
  }),
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: ['huvela.learning.request', 'huvela.learning.teach', 'huvela.learning.my_records'] }),
  extendReferenceProfile({ profile: 'manager', version: 1, capabilities: ['huvela.learning.request', 'huvela.learning.teach', 'huvela.learning.my_records'] }),
].map(entry => ({ ...entry, key: `catalogue.${entry.key}` })));
