/**
 * Reference defaults of operation group `hiring` of the `journeys` area: the HR
 * generalist and the administrator view and manage Hiring Cases. Keys start with the group's name.
 * Joined by the area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { HIRING_MANAGE, HIRING_VIEW } from './kinds';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [HIRING_VIEW, HIRING_MANAGE] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [HIRING_VIEW, HIRING_MANAGE] }),
].map(entry => ({ ...entry, key: `hiring.${entry.key}` })));
