/**
 * Reference defaults of operation group `moderation` of the `intranet` area. Joined by the area's
 * `defaults.ts`.
 *
 * - The community moderator profile (`intranet.community_moderator`, new): reads and moderates
 *   over the Organization. It holds no `intranet_activity`: the reports and decisions a moderator
 *   sees are a fixed projection of the moderation entry points, never a Grant of the class.
 * - The administrator also moderates.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { INTRANET_MODERATE, INTRANET_VIEW } from '../publications/kinds';
import { COMMUNITY_MODERATOR_PROFILE } from './kinds';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: COMMUNITY_MODERATOR_PROFILE,
    labelKey: 'huvela.intranet.moderation.profiles.community_moderator',
    version: 1,
    capabilities: [INTRANET_VIEW, INTRANET_MODERATE],
    dataClasses: ['directory', 'internal_content'],
  }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [INTRANET_MODERATE] }),
].map(item => ({ ...item, key: `moderation.${item.key}` })));
