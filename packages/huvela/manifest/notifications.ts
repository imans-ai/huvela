import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `notifications` kernel module: the list under For me (with the personal
 * preferences), the Organization settings under Settings, and `huvela.notifications.manage` for
 * owners. The list and the preferences use `huvela.self.use`.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-personal', settings: 'huvela-settings-access-workflows' },
  permissions: [
    { code: 'huvela.notifications.manage', labelKey: 'huvela.notifications.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.notifications.manage'],
  },
  navItems: [
    {
      section: 'me',
      order: 30,
      id: 'huvela-notifications',
      labelKey: 'huvela.notifications.nav.mine',
      to: '/huvela/me/notifications',
      icon: 'i-lucide-bell',
      permission: 'huvela.self.use',
    },
    {
      section: 'settings',
      order: 70,
      id: 'huvela-notifications-settings',
      labelKey: 'huvela.notifications.nav.settings',
      to: '/huvela/settings/notifications',
      icon: 'i-lucide-bell-ring',
      permission: 'huvela.notifications.manage',
    },
  ],
});
