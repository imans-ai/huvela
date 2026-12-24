import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `settings` area: the Settings landing page and its Permission.
 * The area is the section and its landing; each kernel module adds its own Settings page as an
 * item of the `settings` section from its own fragment, with its own Permission.
 */
export const fragment = defineManifestFragment({
  navItems: [
    { section: 'settings', order: -10, id: 'huvela-settings-overview', labelKey: 'huvela.nav.items.settings', to: '/huvela/settings', icon: 'i-lucide-settings', permission: 'huvela.settings.view' },
  ],
  permissions: [
    { code: 'huvela.settings.view', labelKey: 'huvela.settings.permissions.view', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.settings.view'],
    editor: ['huvela.settings.view'],
  },
});
