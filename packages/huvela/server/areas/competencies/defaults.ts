/**
 * The `competencies` area's reference defaults, inserted
 * once into every Organization and left alone once it holds them:
 *
 * - the starter items of the Catalog `competencies.group` (values, behavioural, technical,
 *   leadership);
 * - additions to the reference Access Profiles: the employee profile gains
 *   `huvela.competencies.view`; the HR generalist gains `huvela.competencies.view` and `.manage`
 *   and the class `performance`, so a Grant of that profile shows assessed levels; the
 *   administrator gains the two capabilities (it carries every class already);
 * - for direct assessments: the manager profile gains `huvela.competencies.assess` (it
 *   reaches current reports through the reporting line), the administrator gains it and the HR
 *   generalist the class `development` of Observations, both at their version 2.
 *
 * Read by the composition root.
 */
import { extendReferenceProfile } from '../../kernel/access';
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { groupStarterItems } from './kinds';

const CAPABILITIES = ['huvela.competencies.view', 'huvela.competencies.manage'];
const ASSESS = 'huvela.competencies.assess';

/** Each part is a module's `defaults.ts` in shape; its item keys start with the part's name. */
const parts: readonly (ModuleDefaults | null)[] = [
];

export const defaults = defineDefaults([
  ...groupStarterItems,
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: ['huvela.competencies.view'] }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 2, capabilities: CAPABILITIES, dataClasses: ['performance', 'development'] }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: [...CAPABILITIES, ASSESS] }),
  extendReferenceProfile({ profile: 'manager', version: 1, capabilities: [ASSESS] }),
  ...parts.flatMap(part => part?.items ?? []),
]);
