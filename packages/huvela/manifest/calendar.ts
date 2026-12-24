import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `calendar` kernel module: the Calendars page under Settings and its
 * Permissions: `huvela.calendar.view` for editors and owners, `huvela.calendar.manage` (add and remove
 * the Organization's days) for owners.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.calendar.view', labelKey: 'huvela.calendar.permissions.view', group: 'settings' },
    { code: 'huvela.calendar.manage', labelKey: 'huvela.calendar.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.calendar.view', 'huvela.calendar.manage'],
    editor: ['huvela.calendar.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 16,
      id: 'huvela-calendar',
      labelKey: 'huvela.calendar.nav.calendars',
      to: '/huvela/settings/calendars',
      icon: 'i-lucide-calendar-days',
      permission: 'huvela.calendar.view',
    },
  ],
});
