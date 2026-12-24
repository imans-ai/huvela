import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.goals.use'] as const;
const SPECIALISTS = ['huvela.goals.manage', 'huvela.goals.indicators'] as const;
const ADMINISTRATORS = [
  'huvela.goals.export',
  'huvela.goals.configure',
  'huvela.goals.reopen',
  'huvela.goals.confidential',
] as const;

/**
 * Manifest fragment of the `goals` area: the Permissions and navigation. `huvela.team.use` is
 * declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-development', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.goals.use', labelKey: 'huvela.goals.permissions.use', group: 'goals' },
    { code: 'huvela.goals.manage', labelKey: 'huvela.goals.permissions.manage', group: 'goals' },
    { code: 'huvela.goals.indicators', labelKey: 'huvela.goals.permissions.indicators', group: 'goals' },
    { code: 'huvela.goals.export', labelKey: 'huvela.goals.permissions.export', group: 'goals' },
    { code: 'huvela.goals.configure', labelKey: 'huvela.goals.permissions.configure', group: 'goals' },
    { code: 'huvela.goals.reopen', labelKey: 'huvela.goals.permissions.reopen', group: 'goals' },
    { code: 'huvela.goals.confidential', labelKey: 'huvela.goals.permissions.confidential', group: 'goals' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 120, id: 'huvela-me-goals', labelKey: 'huvela.goals.nav.my_goals', to: '/huvela/me/goals', icon: 'i-lucide-target', permission: 'huvela.goals.use' },
    { section: 'team', order: 80, id: 'huvela-team-goals', labelKey: 'huvela.goals.nav.team_goals', to: '/huvela/team/goals', icon: 'i-lucide-target', permission: 'huvela.team.use' },
    {
      section: 'talent',
      order: 10,
      id: 'huvela-goals',
      labelKey: 'huvela.goals.nav.group',
      icon: 'i-lucide-target',
      permission: 'huvela.goals.use',
      children: [
        { id: 'huvela-goals-list', labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals', icon: 'i-lucide-target', permission: 'huvela.goals.use' },
        { id: 'huvela-goals-tree', labelKey: 'huvela.goals.nav.tree', to: '/huvela/goals/tree', icon: 'i-lucide-network', permission: 'huvela.goals.use' },
        { id: 'huvela-goals-map', labelKey: 'huvela.goals.nav.map', to: '/huvela/goals/map', icon: 'i-lucide-map', permission: 'huvela.goals.use' },
        { id: 'huvela-goals-indicators', labelKey: 'huvela.goals.nav.indicators', to: '/huvela/goals/indicators', icon: 'i-lucide-gauge', permission: 'huvela.goals.use' },
        { id: 'huvela-goals-rituals', labelKey: 'huvela.goals_rituals.title', to: '/huvela/goals/rituals', icon: 'i-lucide-repeat', permission: 'huvela.goals.use' },
        { id: 'huvela-goals-cycles', labelKey: 'huvela.goals.nav.cycles', to: '/huvela/goals/cycles', icon: 'i-lucide-calendar-range', permission: 'huvela.goals.manage' },
      ],
    },
    { section: 'settings', order: 160, id: 'huvela-settings-goals', labelKey: 'huvela.goals.nav.settings', to: '/huvela/settings/goals', icon: 'i-lucide-target', permission: 'huvela.goals.configure' },
  ],
});
