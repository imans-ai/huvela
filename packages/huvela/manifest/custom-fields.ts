import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `custom-fields` kernel module: the Custom Fields page under Settings and
 * its Permissions: `huvela.customfields.view` for editors and owners, `huvela.customfields.manage`
 * for owners. A field's values are read and changed under the capabilities of the entity that
 * carries it, through the access module, never under these.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.customfields.view', labelKey: 'huvela.custom_fields.permissions.view', group: 'settings' },
    { code: 'huvela.customfields.manage', labelKey: 'huvela.custom_fields.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.customfields.view', 'huvela.customfields.manage'],
    editor: ['huvela.customfields.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 52,
      id: 'huvela-custom-fields',
      labelKey: 'huvela.custom_fields.nav.custom_fields',
      to: '/huvela/settings/custom-fields',
      icon: 'i-lucide-text-cursor-input',
      permission: 'huvela.customfields.view',
    },
  ],
});
