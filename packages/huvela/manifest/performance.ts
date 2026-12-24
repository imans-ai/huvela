import { defineManifestFragment } from './fragment';

const SPECIALISTS = [
  'huvela.performance.view',
  'huvela.performance.manage',
  'huvela.performance.calibrate',
  'huvela.performance.moderate',
  'huvela.performance.contest_decide',
  'huvela.performance.export',
  'huvela.performance.results_read',
] as const;
const ADMINISTRATORS = ['huvela.performance.configure', 'huvela.performance.results_amend', 'huvela.performance.adverse_impact_read'] as const;
/** Everyone takes part in their own reviews and in those they conduct (the derived rules decide whose). */
const EVERYONE = ['huvela.performance.participate'] as const;

/**
 * Manifest fragment of the `performance` area: the Permissions and navigation.
 * `huvela.performance.participate` (everyone's: one's own reviews and those one conducts, reached
 * through the self, reporting-line and Involvement Rules) opens For me › Performance and My team ›
 * Performance; Review programmes are under `huvela.performance.configure`. `huvela.self.use`,
 * `huvela.talent.read` and `huvela.team.use` are declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-development', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.performance.participate', labelKey: 'huvela.performance.permissions.participate', group: 'performance' },
    { code: 'huvela.performance.view', labelKey: 'huvela.performance.permissions.view', group: 'performance' },
    { code: 'huvela.performance.manage', labelKey: 'huvela.performance.permissions.manage', group: 'performance' },
    { code: 'huvela.performance.calibrate', labelKey: 'huvela.performance.permissions.calibrate', group: 'performance' },
    { code: 'huvela.performance.moderate', labelKey: 'huvela.performance.permissions.moderate', group: 'performance' },
    { code: 'huvela.performance.contest_decide', labelKey: 'huvela.performance.permissions.contest_decide', group: 'performance' },
    { code: 'huvela.performance.export', labelKey: 'huvela.performance.permissions.export', group: 'performance' },
    { code: 'huvela.performance.results_read', labelKey: 'huvela.performance.permissions.results_read', group: 'performance' },
    { code: 'huvela.performance.configure', labelKey: 'huvela.performance.permissions.configure', group: 'performance' },
    { code: 'huvela.performance.results_amend', labelKey: 'huvela.performance.permissions.results_amend', group: 'performance' },
    { code: 'huvela.performance.adverse_impact_read', labelKey: 'huvela.performance.permissions.adverse_impact_read', group: 'performance' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 130, id: 'huvela-me-performance', labelKey: 'huvela.performance.nav.my_performance', to: '/huvela/me/performance', icon: 'i-lucide-star', permission: 'huvela.self.use' },
    { section: 'me', order: 140, id: 'huvela-me-growth', labelKey: 'huvela.performance.nav.my_growth', to: '/huvela/me/growth', icon: 'i-lucide-trending-up', permission: 'huvela.self.use' },
    { section: 'team', order: 90, id: 'huvela-team-performance', labelKey: 'huvela.performance.nav.team_performance', to: '/huvela/team/performance', icon: 'i-lucide-star', permission: 'huvela.team.use' },
    { section: 'team', order: 100, id: 'huvela-team-growth', labelKey: 'huvela.performance.nav.team_growth', to: '/huvela/team/growth', icon: 'i-lucide-trending-up', permission: 'huvela.team.use' },
    {
      section: 'talent',
      order: 20,
      id: 'huvela-performance',
      labelKey: 'huvela.performance.nav.group',
      icon: 'i-lucide-star',
      permission: 'huvela.performance.view',
      children: [
        { id: 'huvela-performance-overview', labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance', icon: 'i-lucide-star', permission: 'huvela.performance.view' },
        { id: 'huvela-performance-cycles', labelKey: 'huvela.performance.nav.cycles', to: '/huvela/performance/cycles', icon: 'i-lucide-calendar-range', permission: 'huvela.performance.view' },
        { id: 'huvela-performance-programmes', labelKey: 'huvela.performance.nav.programmes', to: '/huvela/performance/programmes', icon: 'i-lucide-repeat', permission: 'huvela.performance.configure' },
        { id: 'huvela-performance-calibration', labelKey: 'huvela.performance.nav.calibration', to: '/huvela/performance/calibration', icon: 'i-lucide-scale', permission: 'huvela.performance.calibrate' },
        { id: 'huvela-performance-talent', labelKey: 'huvela.performance.nav.talent', to: '/huvela/performance/talent', icon: 'i-lucide-grid-3x3', permission: 'huvela.talent.read' },
        { id: 'huvela-performance-templates', labelKey: 'huvela.performance.nav.templates', to: '/huvela/performance/templates', icon: 'i-lucide-file-text', permission: 'huvela.performance.configure' },
      ],
    },
    { section: 'settings', order: 170, id: 'huvela-settings-performance', labelKey: 'huvela.performance.nav.settings', to: '/huvela/settings/performance', icon: 'i-lucide-star', permission: 'huvela.performance.configure' },
  ],
});
