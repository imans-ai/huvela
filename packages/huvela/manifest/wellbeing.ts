import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.wellbeing.view'] as const;
const SPECIALISTS = ['huvela.wellbeing.manage', 'huvela.wellbeing.roster', 'huvela.wellbeing.reports'] as const;

/**
 * Manifest fragment of the `wellbeing` area: the Permissions and navigation. The roster
 * additionally requires a Grant.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.wellbeing.view', labelKey: 'huvela.wellbeing.permissions.view', group: 'wellbeing' },
    { code: 'huvela.wellbeing.manage', labelKey: 'huvela.wellbeing.permissions.manage', group: 'wellbeing' },
    { code: 'huvela.wellbeing.roster', labelKey: 'huvela.wellbeing.permissions.roster', group: 'wellbeing' },
    { code: 'huvela.wellbeing.reports', labelKey: 'huvela.wellbeing.permissions.reports', group: 'wellbeing' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS],
    admin: [...EVERYONE, 'huvela.wellbeing.manage'],
    editor: [...EVERYONE, 'huvela.wellbeing.manage'],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', navGroup: 'huvela-me-workplace', id: 'huvela-wellbeing-programmes', labelKey: 'huvela.wellbeing.nav.programmes', to: '/huvela/me/wellbeing', icon: 'i-lucide-heart-pulse', permission: 'huvela.wellbeing.view' },
    {
      section: 'talent',
      id: 'huvela-wellbeing',
      labelKey: 'huvela.wellbeing.nav.group',
      icon: 'i-lucide-heart-pulse',
      permission: 'huvela.wellbeing.view',
      children: [
        { id: 'huvela-wellbeing-manage', labelKey: 'huvela.wellbeing.nav.manage', to: '/huvela/wellbeing/manage', icon: 'i-lucide-settings-2', permission: 'huvela.wellbeing.manage' },
        { id: 'huvela-wellbeing-reports', labelKey: 'huvela.wellbeing.reports', to: '/huvela/wellbeing/reports', icon: 'i-lucide-file-chart-column', permission: 'huvela.wellbeing.reports' },
      ],
    },
  ],
});
