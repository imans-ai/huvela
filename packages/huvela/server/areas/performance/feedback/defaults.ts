/**
 * Reference defaults of operation group `feedback` of the `performance` area,
 * inserted once into every Organization: the HR generalist and the administrator gain
 * `huvela.performance.moderate`, which opens a reported Feedback only through their Grant over its
 * author or recipient. Writing, reading and asking for Feedback hang on
 * `huvela.performance.participate`, which the employee profile already has. No profile reads
 * Feedback content. Item keys start with the group's name.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { PERFORMANCE_MODERATE } from './common';

const items = [
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [PERFORMANCE_MODERATE], dataClasses: ['performance'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [PERFORMANCE_MODERATE] }),
].map(item => ({ ...item, key: `feedback.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
