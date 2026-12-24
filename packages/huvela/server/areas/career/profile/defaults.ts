/**
 * Reference defaults of operation group `profile` of the `career` area: `null`, or `{ items }` as
 * in a module's `defaults.ts`, each item key starting with the group's name. Joined by the area's
 * `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: ['huvela.career.self'] }),
  extendReferenceProfile({ profile: 'manager', version: 1, capabilities: ['huvela.career.self', 'huvela.career.team'] }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: ['huvela.career.view', 'huvela.career.manage'], dataClasses: ['development'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.career.view', 'huvela.career.manage', 'huvela.career.configure'], dataClasses: ['development'] }),
].map(entry => ({ ...entry, key: `profile.${entry.key}` })));
