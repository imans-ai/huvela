/**
 * Reference defaults of operation group `occurrences` of the `safety` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { causeFactor } from './catalog';

export const defaults = defineDefaults(catalogStarterItems(causeFactor, [
  'equipment_design', 'maintenance', 'work_organization', 'environment', 'procedure', 'training', 'communication',
].map(code => ({ code, labelKey: `huvela.safetyOccurrences.factors.${code}` }))));
