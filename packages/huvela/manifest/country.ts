import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `country` kernel module: the Country packs page under Settings and its
 * Permission (`huvela.country.view`, for editors and owners).
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.country.view', labelKey: 'huvela.country.permissions.view', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.country.view'],
    editor: ['huvela.country.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 20,
      id: 'huvela-country-packs',
      labelKey: 'huvela.country.nav.packs',
      to: '/huvela/settings/country-packs',
      icon: 'i-lucide-globe',
      permission: 'huvela.country.view',
    },
  ],
});
