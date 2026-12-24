import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.learning.request', 'huvela.learning.teach', 'huvela.learning.my_records', 'huvela.learning.team'] as const;
const SPECIALISTS = [
  'huvela.learning.view',
  'huvela.learning.manage',
  'huvela.learning.record',
  'huvela.learning.compliance',
] as const;
const ADMINISTRATORS = [
  'huvela.learning.recognise',
  'huvela.learning.exempt',
  'huvela.learning.correct',
  'huvela.learning.configure',
] as const;

/**
 * Manifest fragment of the `learning` area: the Permissions and navigation. `huvela.self.use` and
 * `huvela.team.use` are declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-development', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.learning.request', labelKey: 'huvela.learning.permissions.request', group: 'learning' },
    { code: 'huvela.learning.teach', labelKey: 'huvela.learning.permissions.teach', group: 'learning' },
    { code: 'huvela.learning.my_records', labelKey: 'huvela.learning.permissions.my_records', group: 'learning' },
    { code: 'huvela.learning.team', labelKey: 'huvela.learning.permissions.team', group: 'learning' },
    { code: 'huvela.learning.view', labelKey: 'huvela.learning.permissions.view', group: 'learning' },
    { code: 'huvela.learning.manage', labelKey: 'huvela.learning.permissions.manage', group: 'learning' },
    { code: 'huvela.learning.record', labelKey: 'huvela.learning.permissions.record', group: 'learning' },
    { code: 'huvela.learning.compliance', labelKey: 'huvela.learning.permissions.compliance', group: 'learning' },
    { code: 'huvela.learning.recognise', labelKey: 'huvela.learning.permissions.recognise', group: 'learning' },
    { code: 'huvela.learning.exempt', labelKey: 'huvela.learning.permissions.exempt', group: 'learning' },
    { code: 'huvela.learning.correct', labelKey: 'huvela.learning.permissions.correct', group: 'learning' },
    { code: 'huvela.learning.configure', labelKey: 'huvela.learning.permissions.configure', group: 'learning' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 150, id: 'huvela-me-learning', labelKey: 'huvela.learning.nav.my_learning', to: '/huvela/me/learning', icon: 'i-lucide-graduation-cap', permission: 'huvela.learning.my_records' },
    { section: 'me', order: 160, id: 'huvela-me-teaching', labelKey: 'huvela.learning.nav.my_teaching', to: '/huvela/me/teaching', icon: 'i-lucide-presentation', permission: 'huvela.learning.teach' },
    { section: 'team', order: 110, id: 'huvela-team-learning', labelKey: 'huvela.learning.nav.team_learning', to: '/huvela/team/learning', icon: 'i-lucide-graduation-cap', permission: 'huvela.learning.team' },
    {
      section: 'talent',
      order: 30,
      id: 'huvela-learning',
      labelKey: 'huvela.learning.nav.group',
      icon: 'i-lucide-graduation-cap',
      permission: 'huvela.learning.view',
      children: [
        { id: 'huvela-learning-overview', labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning', icon: 'i-lucide-graduation-cap', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-catalogue', labelKey: 'huvela.learning.nav.catalogue', to: '/huvela/learning/catalogue', icon: 'i-lucide-book-open', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-sessions', labelKey: 'huvela.learning.nav.sessions', to: '/huvela/learning/sessions', icon: 'i-lucide-calendar-check', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-paths', labelKey: 'huvela.learning.nav.paths', to: '/huvela/learning/paths', icon: 'i-lucide-route', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-assignments', labelKey: 'huvela.learning.delivery.assignments', to: '/huvela/learning/assignments', icon: 'i-lucide-list-checks', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-requests', labelKey: 'huvela.learning.nav.requests', to: '/huvela/learning/requests', icon: 'i-lucide-inbox', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-records', labelKey: 'huvela.learning.nav.records', to: '/huvela/learning/records', icon: 'i-lucide-file-check', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-effectiveness', labelKey: 'huvela.learning.nav.effectiveness', to: '/huvela/learning/effectiveness', icon: 'i-lucide-chart-column', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-mentoring', labelKey: 'huvela.learning.nav.mentoring', to: '/huvela/learning/mentoring', icon: 'i-lucide-handshake', permission: 'huvela.learning.view' },
        { id: 'huvela-learning-compliance', labelKey: 'huvela.learning.nav.compliance', to: '/huvela/learning/compliance', icon: 'i-lucide-shield-check', permission: 'huvela.learning.compliance' },
        { id: 'huvela-learning-certifications', labelKey: 'huvela.learning.nav.certifications', to: '/huvela/learning/certifications', icon: 'i-lucide-badge-check', permission: 'huvela.learning.compliance' },
        { id: 'huvela-learning-recognitions', labelKey: 'huvela.learning.nav.recognitions', to: '/huvela/learning/recognitions', icon: 'i-lucide-award', permission: 'huvela.learning.recognise' },
      ],
    },
    { section: 'settings', order: 180, id: 'huvela-settings-learning', labelKey: 'huvela.learning.nav.settings', to: '/huvela/settings/learning', icon: 'i-lucide-graduation-cap', permission: 'huvela.learning.configure' },
  ],
});
