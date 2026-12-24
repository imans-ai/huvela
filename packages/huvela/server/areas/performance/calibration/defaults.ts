/**
 * Reference defaults of operation group `calibration` of the `performance` area: `null`, or `{
 * items }` as in a module's `defaults.ts`, each item key starting with the group's name. Joined by
 * the area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_VIEW } from '../templates/common';
import { PERFORMANCE_CALIBRATE, TALENT_READ } from './access';

export const defaults = defineDefaults([
  defineReferenceProfile({ key: 'performance.talent_partner', labelKey: 'huvela.performance.calibration.talent_partner', version: 1,
    capabilities: [PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_VIEW, PERFORMANCE_CALIBRATE, TALENT_READ, 'huvela.talent.manage'], dataClasses: ['directory', 'employment', 'performance', 'talent'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [PERFORMANCE_CALIBRATE, TALENT_READ, 'huvela.talent.manage'], dataClasses: ['talent'] }),
].map(item => ({ ...item, key: `calibration.${item.key}` })));
