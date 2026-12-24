import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.assets.request', 'huvela.work_access.review'] as const;
const SPECIALISTS = ['huvela.assets.view', 'huvela.assets.manage', 'huvela.work_access.view', 'huvela.work_access.fulfil'] as const;
const ADMINISTRATORS = ['huvela.assets.configure', 'huvela.work_access.configure', 'huvela.assets.charge_refer'] as const;

/**
 * Manifest fragment of the `assets` area: the Permissions and navigation. The specialist pages are
 * one collapsible group, "Assets and access", in the People section; "My equipment" is under For
 * me; the settings page is under Settings. `huvela.self.use` and `huvela.team.use` stay the
 * navigation fragment's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.assets.request', labelKey: 'huvela.assets.permissions.assets_request', group: 'assets' },
    { code: 'huvela.work_access.review', labelKey: 'huvela.assets.permissions.work_access_review', group: 'assets' },
    { code: 'huvela.assets.view', labelKey: 'huvela.assets.permissions.assets_view', group: 'assets' },
    { code: 'huvela.assets.manage', labelKey: 'huvela.assets.permissions.assets_manage', group: 'assets' },
    { code: 'huvela.work_access.view', labelKey: 'huvela.assets.permissions.work_access_view', group: 'assets' },
    { code: 'huvela.work_access.fulfil', labelKey: 'huvela.assets.permissions.work_access_fulfil', group: 'assets' },
    { code: 'huvela.assets.configure', labelKey: 'huvela.assets.permissions.assets_configure', group: 'assets' },
    { code: 'huvela.work_access.configure', labelKey: 'huvela.assets.permissions.work_access_configure', group: 'assets' },
    { code: 'huvela.assets.charge_refer', labelKey: 'huvela.assets.permissions.assets_charge_refer', group: 'assets' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 85, id: 'huvela-access-reviews', labelKey: 'huvela.assets.work_access.reviews.title', to: '/huvela/assets/access-reviews', icon: 'i-lucide-key-round', permission: 'huvela.work_access.review' },
    { section: 'me', order: 80, id: 'huvela-me-equipment', labelKey: 'huvela.assets.nav.my_equipment', to: '/huvela/me/equipment', icon: 'i-lucide-laptop', permission: 'huvela.self.use' },
    {
      section: 'people',
      order: 100,
      id: 'huvela-assets',
      labelKey: 'huvela.assets.nav.group',
      icon: 'i-lucide-package',
      permission: 'huvela.assets.view',
      children: [
        { id: 'huvela-assets-queue', labelKey: 'huvela.assets.nav.queue', to: '/huvela/assets', icon: 'i-lucide-list-checks', permission: 'huvela.assets.view' },
        { id: 'huvela-assets-inventory', labelKey: 'huvela.assets.nav.inventory', to: '/huvela/assets/inventory', icon: 'i-lucide-boxes', permission: 'huvela.assets.view' },
        { id: 'huvela-assets-work-access', labelKey: 'huvela.assets.nav.work_access', to: '/huvela/assets/work-access', icon: 'i-lucide-key-round', permission: 'huvela.work_access.view' },
      ],
    },
    { section: 'settings', id: 'huvela-settings-assets', labelKey: 'huvela.assets.nav.settings', to: '/huvela/settings/assets', icon: 'i-lucide-package-search', permission: 'huvela.assets.configure' },
    { section: 'settings', id: 'huvela-work-resources', labelKey: 'huvela.assets.work_access.resources.title', to: '/huvela/settings/work-resources', icon: 'i-lucide-key-round', permission: 'huvela.work_access.configure' },
  ],
});
