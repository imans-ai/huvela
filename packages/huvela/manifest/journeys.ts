import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.offboarding.request', 'huvela.hiring.participate', 'huvela.alumni.participate'] as const;
const SPECIALISTS = [
  'huvela.journeys.view',
  'huvela.journeys.manage',
  'huvela.hiring.view',
  'huvela.hiring.manage',
  'huvela.offboarding.view',
  'huvela.offboarding.manage',
  'huvela.alumni.manage',
] as const;
const ADMINISTRATORS = [
  'huvela.journeys.configure',
  'huvela.journeys.waive',
  'huvela.offboarding.undisclosed',
  'huvela.offboarding.legal_review',
  'huvela.exit_interviews.read',
  'huvela.rehire_notes.read',
  'huvela.rehire_notes.manage',
] as const;
const OWNER_ONLY = ['huvela.offboarding.early_revocation'] as const;

/**
 * Manifest fragment of the `journeys` area: the Permissions and navigation. The engine's rows are
 * the board, My journey, Team journeys and the templates under Settings; onboarding's is the Trial
 * Reviews worklist under the board; hiring's are Hiring Cases and My hiring, which opens under
 * `huvela.hiring.participate`, the one capability of the `pre_hire` Actor Stage (ADR 0081);
 * offboarding's is Offboarding Cases. `huvela.self.use` and `huvela.team.use` are declared by other
 * fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', team: 'huvela-team-workplace', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.offboarding.request', labelKey: 'huvela.journeys.permissions.offboarding_request', group: 'journeys' },
    { code: 'huvela.hiring.participate', labelKey: 'huvela.journeys.hiring.permissions.participate', group: 'journeys' },
    { code: 'huvela.journeys.view', labelKey: 'huvela.journeys.permissions.journeys_view', group: 'journeys' },
    { code: 'huvela.journeys.manage', labelKey: 'huvela.journeys.permissions.journeys_manage', group: 'journeys' },
    { code: 'huvela.hiring.view', labelKey: 'huvela.journeys.permissions.hiring_view', group: 'journeys' },
    { code: 'huvela.hiring.manage', labelKey: 'huvela.journeys.permissions.hiring_manage', group: 'journeys' },
    { code: 'huvela.offboarding.view', labelKey: 'huvela.journeys.permissions.offboarding_view', group: 'journeys' },
    { code: 'huvela.offboarding.manage', labelKey: 'huvela.journeys.permissions.offboarding_manage', group: 'journeys' },
    { code: 'huvela.alumni.manage', labelKey: 'huvela.journeys.permissions.alumni_manage', group: 'journeys' },
    { code: 'huvela.alumni.participate', labelKey: 'huvela.journeys.alumni.permission', group: 'journeys' },
    { code: 'huvela.journeys.configure', labelKey: 'huvela.journeys.permissions.journeys_configure', group: 'journeys' },
    { code: 'huvela.journeys.waive', labelKey: 'huvela.journeys.permissions.journeys_waive', group: 'journeys' },
    { code: 'huvela.offboarding.undisclosed', labelKey: 'huvela.journeys.permissions.offboarding_undisclosed', group: 'journeys' },
    { code: 'huvela.offboarding.legal_review', labelKey: 'huvela.journeys.permissions.offboarding_legal_review', group: 'journeys' },
    { code: 'huvela.exit_interviews.read', labelKey: 'huvela.journeys.permissions.exit_interviews_read', group: 'journeys' },
    { code: 'huvela.rehire_notes.read', labelKey: 'huvela.journeys.permissions.rehire_notes_read', group: 'journeys' },
    { code: 'huvela.rehire_notes.manage', labelKey: 'huvela.journeys.permissions.rehire_notes_manage', group: 'journeys' },
    { code: 'huvela.offboarding.early_revocation', labelKey: 'huvela.journeys.permissions.offboarding_early_revocation', group: 'journeys' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS, ...OWNER_ONLY],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 100, id: 'huvela-me-hiring', labelKey: 'huvela.journeys.nav.my_hiring', to: '/huvela/me/hiring', icon: 'i-lucide-user-round-check', permission: 'huvela.hiring.participate' },
    { section: 'me', order: 110, id: 'huvela-me-journey', labelKey: 'huvela.journeys.nav.my_journey', to: '/huvela/me/journey', icon: 'i-lucide-route', permission: 'huvela.self.use' },
    { section: 'me', order: 115, id: 'huvela-me-alumni', labelKey: 'huvela.journeys.alumni.mine', to: '/huvela/me/alumni', icon: 'i-lucide-users-round', permission: 'huvela.alumni.participate' },
    { section: 'team', order: 70, id: 'huvela-team-journeys', labelKey: 'huvela.journeys.nav.team_journeys', to: '/huvela/team/journeys', icon: 'i-lucide-route', permission: 'huvela.team.use' },
    {
      section: 'people',
      order: 90,
      id: 'huvela-journeys',
      labelKey: 'huvela.journeys.nav.group',
      icon: 'i-lucide-route',
      permission: 'huvela.journeys.view',
      children: [
        { id: 'huvela-journeys-board', labelKey: 'huvela.journeys.nav.board', to: '/huvela/journeys', icon: 'i-lucide-kanban', permission: 'huvela.journeys.view' },
        { id: 'huvela-journeys-trial-reviews', labelKey: 'huvela.journeys.onboarding.nav.trial_reviews', to: '/huvela/journeys/trial-reviews', icon: 'i-lucide-gavel', permission: 'huvela.journeys.view' },
        { id: 'huvela-journeys-hiring', labelKey: 'huvela.journeys.nav.hiring', to: '/huvela/journeys/hiring', icon: 'i-lucide-user-plus', permission: 'huvela.hiring.view' },
        { id: 'huvela-journeys-offboarding', labelKey: 'huvela.journeys.nav.offboarding', to: '/huvela/journeys/offboarding', icon: 'i-lucide-log-out', permission: 'huvela.offboarding.view' },
        { id: 'huvela-journeys-alumni', labelKey: 'huvela.journeys.nav.alumni', to: '/huvela/journeys/alumni', icon: 'i-lucide-users-round', permission: 'huvela.alumni.manage' },
      ],
    },
    { section: 'settings', order: 150, id: 'huvela-settings-journeys', labelKey: 'huvela.journeys.nav.settings', to: '/huvela/settings/journeys', icon: 'i-lucide-route', permission: 'huvela.journeys.configure' },
  ],
});
