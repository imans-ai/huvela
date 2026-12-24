import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.succession.propose'] as const;
const ADMINISTRATORS = [
  'huvela.succession.read',
  'huvela.succession.manage',
  'huvela.succession.export',
  'huvela.succession.configure',
] as const;

/**
 * Manifest fragment of the `succession` area: the Permissions and navigation. Succession has no
 * Person Record tab and no row in My team beyond one's own proposals. `huvela.talent.manage` is the
 * access kernel's and `huvela.team.use` the navigation fragment's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { team: 'huvela-team-development', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.succession.propose', labelKey: 'huvela.succession.permissions.propose', group: 'succession' },
    { code: 'huvela.succession.read', labelKey: 'huvela.succession.permissions.read', group: 'succession' },
    { code: 'huvela.succession.manage', labelKey: 'huvela.succession.permissions.manage', group: 'succession' },
    { code: 'huvela.succession.export', labelKey: 'huvela.succession.permissions.export', group: 'succession' },
    { code: 'huvela.succession.configure', labelKey: 'huvela.succession.permissions.configure', group: 'succession' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...ADMINISTRATORS],
    editor: [...EVERYONE],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'team', order: 150, id: 'huvela-team-succession', labelKey: 'huvela.succession.nav.team_succession', to: '/huvela/team/succession', icon: 'i-lucide-network', permission: 'huvela.succession.propose' },
    {
      section: 'talent',
      order: 44,
      id: 'huvela-succession',
      labelKey: 'huvela.succession.nav.group',
      icon: 'i-lucide-network',
      permission: 'huvela.succession.read',
      children: [
        { id: 'huvela-succession-overview', labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession', icon: 'i-lucide-network', permission: 'huvela.succession.read' },
        { id: 'huvela-succession-plans', labelKey: 'huvela.succession.nav.plans', to: '/huvela/succession/plans', icon: 'i-lucide-git-fork', permission: 'huvela.succession.read' },
        { id: 'huvela-succession-pools', labelKey: 'huvela.succession.nav.pools', to: '/huvela/succession/pools', icon: 'i-lucide-users', permission: 'huvela.succession.read' },
        { id: 'huvela-succession-reviews', labelKey: 'huvela.succession.nav.reviews', to: '/huvela/succession/reviews', icon: 'i-lucide-calendar-check', permission: 'huvela.succession.read' },
      ],
    },
    { section: 'settings', order: 220, id: 'huvela-settings-succession', labelKey: 'huvela.succession.nav.settings', to: '/huvela/settings/succession', icon: 'i-lucide-network', permission: 'huvela.succession.configure' },
  ],
});
