import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.career.promotions_nominate', 'huvela.career.opportunities_host', 'huvela.career.self', 'huvela.career.team'] as const;
const SPECIALISTS = ['huvela.career.view', 'huvela.career.manage', 'huvela.career.discover'] as const;
const ADMINISTRATORS = ['huvela.career.promotions_manage', 'huvela.career.configure'] as const;

/**
 * Manifest fragment of the `career` area: the Permissions and navigation. The App Kit takes only
 * `<app>.<resource>.<action>`, so a four-part code such as `huvela.career.promotions.nominate`
 * joins its last two parts with an underscore. `huvela.self.use` and `huvela.team.use` are declared
 * by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-development', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.career.self', labelKey: 'huvela.career_profile.self', group: 'career' },
    { code: 'huvela.career.team', labelKey: 'huvela.career_profile.team', group: 'career' },
    { code: 'huvela.career.promotions_nominate', labelKey: 'huvela.career.permissions.promotions_nominate', group: 'career' },
    { code: 'huvela.career.opportunities_host', labelKey: 'huvela.career.permissions.opportunities_host', group: 'career' },
    { code: 'huvela.career.view', labelKey: 'huvela.career.permissions.view', group: 'career' },
    { code: 'huvela.career.manage', labelKey: 'huvela.career.permissions.manage', group: 'career' },
    { code: 'huvela.career.discover', labelKey: 'huvela.career.permissions.discover', group: 'career' },
    { code: 'huvela.career.promotions_manage', labelKey: 'huvela.career.permissions.promotions_manage', group: 'career' },
    { code: 'huvela.career.configure', labelKey: 'huvela.career.permissions.configure', group: 'career' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 240, id: 'huvela-me-career', labelKey: 'huvela.career.nav.my_career', to: '/huvela/me/career', icon: 'i-lucide-trending-up', permission: 'huvela.self.use' },
    { section: 'me', order: 250, id: 'huvela-me-hosting', labelKey: 'huvela.career.nav.hosting', to: '/huvela/me/hosting', icon: 'i-lucide-door-open', permission: 'huvela.career.opportunities_host' },
    { section: 'team', order: 140, id: 'huvela-team-career', labelKey: 'huvela.career.nav.team_career', to: '/huvela/team/career', icon: 'i-lucide-trending-up', permission: 'huvela.team.use' },
    {
      section: 'talent',
      order: 40,
      id: 'huvela-career',
      labelKey: 'huvela.career.nav.group',
      icon: 'i-lucide-trending-up',
      permission: 'huvela.career.view',
      children: [
        { id: 'huvela-career-overview', labelKey: 'huvela.career.nav.overview', to: '/huvela/career', icon: 'i-lucide-route', permission: 'huvela.career.view' },
        { id: 'huvela-career-opportunities', labelKey: 'huvela.career.nav.opportunities', to: '/huvela/career/opportunities', icon: 'i-lucide-door-open', permission: 'huvela.career.view' },
        { id: 'huvela-career-promotions', labelKey: 'huvela.career.nav.promotions', to: '/huvela/career/promotions', icon: 'i-lucide-arrow-up-right', permission: 'huvela.career.view' },
      ],
    },
    { section: 'settings', order: 210, id: 'huvela-settings-career', labelKey: 'huvela.career.nav.settings', to: '/huvela/settings/career', icon: 'i-lucide-trending-up', permission: 'huvela.career.configure' },
  ],
});
