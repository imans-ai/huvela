/**
 * The `recognition` area's reference defaults: what the reference Access Profiles gain. The
 * employee gives, receives and sees the wall and Celebrations; the HR generalist moderates; the
 * administrator configures. The settings themselves need no default row: they are read with the
 * shipped values until saved. Read by the composition root.
 */
import { extendReferenceProfile } from '../../kernel/access';
import { defineDefaults } from '../../kernel/seeding';
import { RECOGNITION_CONFIGURE, RECOGNITION_MODERATE, RECOGNITION_USE } from './kinds';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [RECOGNITION_USE] }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [RECOGNITION_USE, RECOGNITION_MODERATE], dataClasses: ['internal_content'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [RECOGNITION_USE, RECOGNITION_CONFIGURE], dataClasses: ['internal_content'] }),
]);
