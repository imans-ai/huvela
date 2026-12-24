import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `catalog` kernel module: the Catalogs page under Settings and its
 * Permissions: `huvela.catalog.view` for editors and owners, `huvela.catalog.manage` for owners.
 * Reading the items a form offers needs no Permission of its own.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.catalog.view', labelKey: 'huvela.catalog.permissions.view', group: 'settings' },
    { code: 'huvela.catalog.manage', labelKey: 'huvela.catalog.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.catalog.view', 'huvela.catalog.manage'],
    editor: ['huvela.catalog.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 50,
      id: 'huvela-catalog',
      labelKey: 'huvela.catalog.nav.catalogs',
      to: '/huvela/settings/catalogs',
      icon: 'i-lucide-list',
      permission: 'huvela.catalog.view',
    },
  ],
});
