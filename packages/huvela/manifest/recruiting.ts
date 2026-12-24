import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.recruiting.requisitions_request', 'huvela.recruiting.participate'] as const;
const SPECIALISTS = [
  'huvela.recruiting.view',
  'huvela.recruiting.manage',
  'huvela.recruiting.requisitions_manage',
  'huvela.recruiting.offers_manage',
  'huvela.recruiting.talent_search',
  'huvela.recruiting.insights_view',
] as const;
const ADMINISTRATORS = [
  'huvela.recruiting.offers_authorize',
  'huvela.recruiting.configure',
  'huvela.recruiting.export',
  'huvela.recruiting.confidential_view',
] as const;

/**
 * Manifest fragment of the `recruiting` area: the Permissions and navigation. `huvela.self.use` is
 * declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-workplace', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.recruiting.requisitions_request', labelKey: 'huvela.recruiting.permissions.requisitions_request', group: 'recruiting' },
    { code: 'huvela.recruiting.participate', labelKey: 'huvela.recruiting.permissions.participate', group: 'recruiting' },
    { code: 'huvela.recruiting.view', labelKey: 'huvela.recruiting.permissions.view', group: 'recruiting' },
    { code: 'huvela.recruiting.manage', labelKey: 'huvela.recruiting.permissions.manage', group: 'recruiting' },
    { code: 'huvela.recruiting.requisitions_manage', labelKey: 'huvela.recruiting.permissions.requisitions_manage', group: 'recruiting' },
    { code: 'huvela.recruiting.offers_manage', labelKey: 'huvela.recruiting.permissions.offers_manage', group: 'recruiting' },
    { code: 'huvela.recruiting.talent_search', labelKey: 'huvela.recruiting.permissions.talent_search', group: 'recruiting' },
    { code: 'huvela.recruiting.insights_view', labelKey: 'huvela.recruiting.permissions.insights_view', group: 'recruiting' },
    { code: 'huvela.recruiting.offers_authorize', labelKey: 'huvela.recruiting.permissions.offers_authorize', group: 'recruiting' },
    { code: 'huvela.recruiting.configure', labelKey: 'huvela.recruiting.permissions.configure', group: 'recruiting' },
    { code: 'huvela.recruiting.export', labelKey: 'huvela.recruiting.permissions.export', group: 'recruiting' },
    { code: 'huvela.recruiting.confidential_view', labelKey: 'huvela.recruiting.permissions.confidential_view', group: 'recruiting' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 170, id: 'huvela-me-interviews', labelKey: 'huvela.recruiting.nav.my_interviews', to: '/huvela/me/interviews', icon: 'i-lucide-messages-square', permission: 'huvela.recruiting.participate' },
    { section: 'me', order: 180, id: 'huvela-me-openings', labelKey: 'huvela.recruiting.nav.my_openings', to: '/huvela/me/openings', icon: 'i-lucide-door-open', permission: 'huvela.self.use' },
    { section: 'team', order: 60, id: 'huvela-team-hiring', labelKey: 'huvela.recruiting.nav.team_hiring', to: '/huvela/team/hiring', icon: 'i-lucide-user-plus', permission: 'huvela.recruiting.participate' },
    {
      section: 'talent',
      order: 60,
      id: 'huvela-recruiting',
      labelKey: 'huvela.recruiting.nav.group',
      icon: 'i-lucide-user-search',
      permission: 'huvela.recruiting.view',
      children: [
        { id: 'huvela-recruiting-worklist', labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting', icon: 'i-lucide-list-checks', permission: 'huvela.recruiting.view' },
        { id: 'huvela-recruiting-requisitions', labelKey: 'huvela.recruiting.nav.requisitions', to: '/huvela/recruiting/requisitions', icon: 'i-lucide-file-plus', permission: 'huvela.recruiting.view' },
        { id: 'huvela-recruiting-openings', labelKey: 'huvela.recruiting.nav.openings', to: '/huvela/recruiting/openings', icon: 'i-lucide-briefcase', permission: 'huvela.recruiting.view' },
        { id: 'huvela-recruiting-talent', labelKey: 'huvela.recruiting.nav.talent', to: '/huvela/recruiting/talent', icon: 'i-lucide-users', permission: 'huvela.recruiting.talent_search' },
        { id: 'huvela-recruiting-intake', labelKey: 'huvela.recruiting.nav.intake', to: '/huvela/recruiting/intake', icon: 'i-lucide-inbox', permission: 'huvela.recruiting.manage' },
        { id: 'huvela-recruiting-interviews', labelKey: 'huvela.recruiting.nav.interviews', to: '/huvela/recruiting/interviews', icon: 'i-lucide-calendar-clock', permission: 'huvela.recruiting.view' },
        { id: 'huvela-recruiting-offers', labelKey: 'huvela.recruiting.nav.offers', to: '/huvela/recruiting/offers', icon: 'i-lucide-file-signature', permission: 'huvela.recruiting.offers_manage' },
        { id: 'huvela-recruiting-insights', labelKey: 'huvela.recruiting.nav.insights', to: '/huvela/recruiting/insights', icon: 'i-lucide-chart-column', permission: 'huvela.recruiting.insights_view' },
      ],
    },
    { section: 'settings', order: 140, id: 'huvela-settings-recruiting', labelKey: 'huvela.recruiting.nav.settings', to: '/huvela/settings/recruiting', icon: 'i-lucide-user-search', permission: 'huvela.recruiting.configure' },
  ],
});
