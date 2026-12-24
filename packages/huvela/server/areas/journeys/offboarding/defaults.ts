/**
 * Reference defaults of operation group `offboarding` of the `journeys` area:
 * the HR generalist views and manages Offboarding Cases; the administrator also sees undisclosed
 * ones (still only from their Need-to-know List), gives the legal review and reads exit material
 * and Rehire Notes. Keys start with the group's name. Joined by the area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { EXIT_INTERVIEWS_READ, OFFBOARDING_MANAGE, OFFBOARDING_UNDISCLOSED, OFFBOARDING_VIEW, REHIRE_NOTES_MANAGE, REHIRE_NOTES_READ } from './kinds';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [OFFBOARDING_VIEW, OFFBOARDING_MANAGE] }),
  extendReferenceProfile({
    profile: 'administrator',
    version: 1,
    capabilities: [OFFBOARDING_VIEW, OFFBOARDING_MANAGE, OFFBOARDING_UNDISCLOSED, EXIT_INTERVIEWS_READ, REHIRE_NOTES_READ, REHIRE_NOTES_MANAGE],
  }),
].map(entry => ({ ...entry, key: `offboarding.${entry.key}` })));
