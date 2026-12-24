/**
 * Reference defaults of operation group `publications` of the `intranet` area. Joined by the area's
 * `defaults.ts`.
 *
 * - The starter announcement categories: general, people, benefits, safety, operations, event.
 * - The communicator profile (`intranet.communicator`): it speaks for the Issuers its Grants cover
 *   and reviews their announcements. It holds `huvela.intranet.spaces_manage` and
 *   `huvela.audiences.use`; the `events` and `library` groups extend it in their own defaults.
 * - The employee reads and posts; the administrator also announces and manages Spaces.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { AUDIENCES_USE } from '../../../kernel/audience';
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { STARTER_CATEGORIES } from './domain/model';
import { COMMUNICATOR_PROFILE, INTRANET_ANNOUNCE, INTRANET_POST, INTRANET_SPACES_MANAGE, INTRANET_VIEW, categoryCatalog } from './kinds';

export const defaults = defineDefaults([
  ...catalogStarterItems(categoryCatalog, STARTER_CATEGORIES.map(code => ({ code, labelKey: `huvela.intranet.publications.categories.${code}` }))),
  defineReferenceProfile({
    key: COMMUNICATOR_PROFILE,
    labelKey: 'huvela.intranet.publications.profiles.communicator',
    version: 1,
    capabilities: [INTRANET_VIEW, INTRANET_POST, INTRANET_ANNOUNCE, INTRANET_SPACES_MANAGE, AUDIENCES_USE],
    dataClasses: ['directory', 'employment', 'internal_content'],
  }),
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [INTRANET_VIEW, INTRANET_POST] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [INTRANET_VIEW, INTRANET_POST, INTRANET_ANNOUNCE, INTRANET_SPACES_MANAGE], dataClasses: ['internal_content'] }),
].map(item => ({ ...item, key: `publications.${item.key}` })));
