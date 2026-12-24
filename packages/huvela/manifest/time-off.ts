import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.time_off.request'] as const;
const SPECIALISTS = ['huvela.time_off.view', 'huvela.time_off.manage', 'huvela.time_off.program', 'huvela.time_off.export'] as const;
const ADMINISTRATORS = [
  'huvela.time_off.override', 'huvela.time_off.backdate', 'huvela.time_off.balances_adjust', 'huvela.time_off.configure',
  'huvela.time_off.certificates_review',
] as const;

/**
 * Manifest fragment of the `time-off` area: the Permissions and navigation. `huvela.self.use` and
 * `huvela.team.use` stay the navigation fragment's and the Host Permissions of the For me and My
 * team pages; `huvela.time_off.request` is the area's own code for what a worker asks for themself
 * and a manager for a report, held by every Role. Absences, leaves, certificates and balances are
 * tabs of "Time off", so they have no row of their own.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-time-attendance', team: 'huvela-team-time-attendance', settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.time_off.request', labelKey: 'huvela.time_off_requests.permissions.request', group: 'administration' },
    { code: 'huvela.time_off.view', labelKey: 'huvela.time_off.permissions.view', group: 'administration' },
    { code: 'huvela.time_off.manage', labelKey: 'huvela.time_off.permissions.manage', group: 'administration' },
    { code: 'huvela.time_off.program', labelKey: 'huvela.time_off.permissions.program', group: 'administration' },
    { code: 'huvela.time_off.export', labelKey: 'huvela.time_off.permissions.export', group: 'administration' },
    { code: 'huvela.time_off.override', labelKey: 'huvela.time_off.permissions.override', group: 'administration' },
    { code: 'huvela.time_off.backdate', labelKey: 'huvela.time_off.permissions.backdate', group: 'administration' },
    { code: 'huvela.time_off.balances_adjust', labelKey: 'huvela.time_off.permissions.balances_adjust', group: 'administration' },
    { code: 'huvela.time_off.configure', labelKey: 'huvela.time_off.permissions.configure', group: 'settings' },
    { code: 'huvela.time_off.certificates_review', labelKey: 'huvela.time_off.permissions.certificates_review', group: 'administration' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 40, id: 'huvela-me-time-off', labelKey: 'huvela.time_off.nav.my_time_off', to: '/huvela/me/time-off', icon: 'i-lucide-tree-palm', permission: 'huvela.self.use' },
    { section: 'me', order: 45, id: 'huvela-me-vacation', labelKey: 'huvela.time_off_programming.nav.my_vacation', to: '/huvela/me/time-off/vacation', icon: 'i-lucide-sun', permission: 'huvela.self.use' },
    { section: 'team', order: 20, id: 'huvela-team-time-off', labelKey: 'huvela.time_off.nav.team_time_off', to: '/huvela/team/time-off', icon: 'i-lucide-calendar-range', permission: 'huvela.team.use' },
    { section: 'team', order: 25, id: 'huvela-team-vacation', labelKey: 'huvela.time_off_programming.nav.team_vacation', to: '/huvela/team/vacation', icon: 'i-lucide-sun', permission: 'huvela.team.use' },
    { section: 'administration', order: 10, id: 'huvela-time-off', labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off', icon: 'i-lucide-calendar-off', permission: 'huvela.time_off.view' },
    { section: 'administration', order: 20, id: 'huvela-time-off-vacation', labelKey: 'huvela.time_off.nav.vacation', to: '/huvela/time-off/vacation', icon: 'i-lucide-sun', permission: 'huvela.time_off.view' },
    { section: 'administration', order: 25, id: 'huvela-time-off-gaps', labelKey: 'huvela.time_off.handoffs.gaps.title', to: '/huvela/time-off/gaps', icon: 'i-lucide-calendar-search', permission: 'huvela.time_off.view' },
    { section: 'settings', order: 80, id: 'huvela-settings-time-off', labelKey: 'huvela.time_off.nav.settings', to: '/huvela/settings/time-off', icon: 'i-lucide-calendar-cog', permission: 'huvela.time_off.configure' },
  ],
});
