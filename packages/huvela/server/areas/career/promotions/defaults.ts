/**
 * Reference defaults of operation group `promotions` of the `career` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 2, capabilities: ['huvela.career.promotions_manage'] }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: ['huvela.career.promotions_manage'] }),
].map(entry => ({ ...entry, key: `promotions.${entry.key}` })));
