/**
 * Reference defaults of operation group `psychosocial` of the `safety` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { FACTORS, factorCatalog } from './assessment';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.safety.configure', 'huvela.safety.psychosocial_manage'] }),
  ...catalogStarterItems(factorCatalog, FACTORS.map(code => ({ code, labelKey: `huvela.safety.psychosocial.factors.${code}` }))),
  defineReferenceProfile({ key: 'safety.psychosocial_reader', labelKey: 'huvela.safety.psychosocial.summaryPermission', version: 1,
    capabilities: ['huvela.safety.psychosocial_summary'], dataClasses: [] }),
]);
