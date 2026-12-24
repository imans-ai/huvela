/**
 * Reference defaults of operation group `work-access` of the `assets` area: the starter items of
 * the `assets.work_resource_kind` Catalog (e-mail, application, VPN, drive, door group, card,
 * other), inserted once into every Organization. Keys start with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { STARTER_RESOURCE_KINDS } from './domain/model';
import { WORK_ACCESS_CONFIGURE, WORK_ACCESS_FULFIL, WORK_ACCESS_VIEW, resourceKindCatalog } from './kinds';
import { ACCESS_CUSTODIAN_PROFILE } from './notices';

export const defaults = defineDefaults([
  ...catalogStarterItems(resourceKindCatalog, STARTER_RESOURCE_KINDS.map(code => ({ code, labelKey: `huvela.assets.work_access.resource_kinds.${code}` }))),
  defineReferenceProfile({
    key: ACCESS_CUSTODIAN_PROFILE,
    labelKey: 'huvela.assets.work_access.profiles.access_custodian',
    version: 2,
    capabilities: [WORK_ACCESS_VIEW, WORK_ACCESS_FULFIL, 'huvela.issuance.perform'],
    dataClasses: ['directory', 'employment'],
  }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [WORK_ACCESS_VIEW, WORK_ACCESS_FULFIL] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [WORK_ACCESS_VIEW, WORK_ACCESS_FULFIL, WORK_ACCESS_CONFIGURE] }),
].map(item => ({ ...item, key: `work-access.${item.key}` })));
