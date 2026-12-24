/**
 * Reference defaults of operation group `plans` of the `succession` area: `null`, or `{ items }` as
 * in a module's `defaults.ts`, each item key starting with the group's name. Joined by the area's
 * `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { criteriaCodes, criticality, exitReasons, readiness, readinessCodes, reasonCodes } from '../catalogs';

const items = (codes: readonly string[]) => codes.map(code => ({ code, labelKey: `huvela.succession.catalog.${code}` }));

export const defaults = defineDefaults([
  ...catalogStarterItems(criticality, items(criteriaCodes)),
  ...catalogStarterItems(readiness, items(readinessCodes)),
  ...catalogStarterItems(exitReasons, items(reasonCodes)),
  defineReferenceProfile({ key: 'succession.planner', labelKey: 'huvela.succession.profile', version: 1,
    capabilities: ['huvela.succession.read', 'huvela.succession.manage', 'huvela.succession.export', 'huvela.talent.read', 'huvela.talent.manage', 'huvela.career.view'],
    dataClasses: ['talent', 'development', 'directory', 'employment'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.succession.read', 'huvela.succession.manage',
    'huvela.succession.export', 'huvela.succession.configure', 'huvela.succession.propose', 'huvela.talent.read', 'huvela.talent.manage'] }),
]);
