import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `structure` kernel module: its Settings pages (Legal Entities,
 * Establishments, Work Locations; the first run is reached from them and from Home) and their
 * Permissions: `huvela.structure.view` for editors and owners, `huvela.structure.manage` for owners.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.structure.view', labelKey: 'huvela.structure.permissions.view', group: 'settings' },
    { code: 'huvela.structure.manage', labelKey: 'huvela.structure.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.structure.view', 'huvela.structure.manage'],
    editor: ['huvela.structure.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 10,
      id: 'huvela-structure-legal-entities',
      labelKey: 'huvela.structure.nav.legal_entities',
      to: '/huvela/settings/structure',
      icon: 'i-lucide-landmark',
      permission: 'huvela.structure.view',
    },
    {
      section: 'settings',
      order: 12,
      id: 'huvela-structure-establishments',
      labelKey: 'huvela.structure.nav.establishments',
      to: '/huvela/settings/structure/establishments',
      icon: 'i-lucide-building-2',
      permission: 'huvela.structure.view',
    },
    {
      section: 'settings',
      order: 14,
      id: 'huvela-structure-work-locations',
      labelKey: 'huvela.structure.nav.work_locations',
      to: '/huvela/settings/structure/work-locations',
      icon: 'i-lucide-map-pin',
      permission: 'huvela.structure.view',
    },
  ],
});
