import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `agenda` kernel module (ADR 0033): the DP calendar under Personnel
 * administration (`huvela.agenda.view`) and its settings, the Responsibility Matrix and recurring
 * Organization items (`huvela.agenda.manage`).
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.agenda.view', labelKey: 'huvela.agenda.permissions.view', group: 'administration' },
    { code: 'huvela.agenda.manage', labelKey: 'huvela.agenda.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.agenda.view', 'huvela.agenda.manage'],
    admin: ['huvela.agenda.view', 'huvela.agenda.manage'],
    editor: ['huvela.agenda.view'],
  },
  navItems: [
    { section: 'administration', order: 40, id: 'huvela-agenda', labelKey: 'huvela.agenda.nav.agenda', to: '/huvela/agenda', icon: 'i-lucide-calendar-check', permission: 'huvela.agenda.view' },
    { section: 'settings', order: 82, id: 'huvela-settings-agenda', labelKey: 'huvela.agenda.nav.settings', to: '/huvela/settings/agenda', icon: 'i-lucide-calendar-clock', permission: 'huvela.agenda.manage' },
  ],
});
