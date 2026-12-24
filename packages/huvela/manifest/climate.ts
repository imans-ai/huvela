import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.climate_results.team', 'huvela.climate_plans.team'] as const;
const SPECIALISTS = ['huvela.climate.view', 'huvela.climate.manage', 'huvela.climate_plans.manage'] as const;
const ADMINISTRATORS = ['huvela.climate.configure', 'huvela.climate_results.read', 'huvela.climate_results.export'] as const;
const OWNER_ONLY = ['huvela.climate_comments.review'] as const;

/**
 * Manifest fragment of the `climate` area: the Permissions and navigation. A Round's results and
 * comments open from the Round, so they have no row. `huvela.climate_comments.review` works only
 * with a Grant of the comment reviewer profile. `huvela.questionnaire.configure` and
 * `huvela.questionnaire.minimum_lower` are the questionnaire kernel's; `huvela.self.use` is the
 * navigation fragment's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', team: 'huvela-team-workplace', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.climate.view', labelKey: 'huvela.climate.permissions.view', group: 'climate' },
    { code: 'huvela.climate.manage', labelKey: 'huvela.climate.permissions.manage', group: 'climate' },
    { code: 'huvela.climate.configure', labelKey: 'huvela.climate.permissions.configure', group: 'climate' },
    { code: 'huvela.climate_results.team', labelKey: 'huvela.climate.permissions.results_team', group: 'climate' },
    { code: 'huvela.climate_results.read', labelKey: 'huvela.climate.permissions.results_read', group: 'climate' },
    { code: 'huvela.climate_results.export', labelKey: 'huvela.climate.permissions.results_export', group: 'climate' },
    { code: 'huvela.climate_plans.team', labelKey: 'huvela.climate.permissions.plans_team', group: 'climate' },
    { code: 'huvela.climate_plans.manage', labelKey: 'huvela.climate.permissions.plans_manage', group: 'climate' },
    { code: 'huvela.climate_comments.review', labelKey: 'huvela.climate.permissions.comments_review', group: 'climate' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS, ...OWNER_ONLY],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 260, id: 'huvela-me-listening', labelKey: 'huvela.climate.nav.my_listening', to: '/huvela/me/listening', icon: 'i-lucide-message-circle-heart', permission: 'huvela.self.use' },
    { section: 'team', order: 160, id: 'huvela-team-listening', labelKey: 'huvela.climate.nav.team_listening', to: '/huvela/team/listening', icon: 'i-lucide-message-circle-heart', permission: 'huvela.climate_results.team' },
    {
      section: 'talent',
      order: 30,
      id: 'huvela-climate',
      labelKey: 'huvela.climate.nav.group',
      icon: 'i-lucide-message-circle-heart',
      permission: 'huvela.climate.view',
      children: [
        { id: 'huvela-climate-surveys', labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys', icon: 'i-lucide-clipboard-list', permission: 'huvela.climate.view' },
        { id: 'huvela-climate-plans', labelKey: 'huvela.climate.nav.plans', to: '/huvela/climate/plans', icon: 'i-lucide-list-todo', permission: 'huvela.climate_plans.team' },
        { id: 'huvela-climate-bank', labelKey: 'huvela.climate.nav.bank', to: '/huvela/climate/bank', icon: 'i-lucide-library', permission: 'huvela.climate.manage' },
      ],
    },
    { section: 'settings', order: 230, id: 'huvela-settings-engagement', labelKey: 'huvela.climate.nav.settings', to: '/huvela/settings/engagement', icon: 'i-lucide-message-circle-heart', permission: 'huvela.climate.configure' },
  ],
});
