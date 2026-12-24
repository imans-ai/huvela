import { defineManifestFragment } from './fragment';

const SPECIALISTS = [
  'huvela.safety.view',
  'huvela.safety.exposure_manage',
  'huvela.safety.hazard_pay_view',
  'huvela.safety.authorizations_manage',
  'huvela.safety.equipment_issue',
  'huvela.safety.occurrences_manage',
  'huvela.safety.accident_reports_decide',
  'huvela.safety.actions_manage',
  'huvela.safety.committee_view',
  'huvela.safety.committee_manage',
  'huvela.safety.documents_manage',
  'huvela.safety.psychosocial_manage',
  'huvela.safety.psychosocial_summary',
  'huvela.safety.statistics_view',
] as const;
const ADMINISTRATORS = ['huvela.safety.export', 'huvela.safety.configure'] as const;

/**
 * Manifest fragment of the `safety` area: the Permissions and navigation. `huvela.self.use` and
 * `huvela.team.use` are declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', team: 'huvela-team-workplace', settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.safety.view', labelKey: 'huvela.safety.permissions.view', group: 'safety' },
    { code: 'huvela.safety.exposure_manage', labelKey: 'huvela.safety.permissions.exposure_manage', group: 'safety' },
    { code: 'huvela.safety.hazard_pay_view', labelKey: 'huvela.safety.register.hazard_pay_view', group: 'safety' },
    { code: 'huvela.safety.authorizations_manage', labelKey: 'huvela.safety.permissions.authorizations_manage', group: 'safety' },
    { code: 'huvela.safety.equipment_issue', labelKey: 'huvela.safety.permissions.equipment_issue', group: 'safety' },
    { code: 'huvela.safety.occurrences_manage', labelKey: 'huvela.safety.permissions.occurrences_manage', group: 'safety' },
    { code: 'huvela.safety.accident_reports_decide', labelKey: 'huvela.safety.permissions.accident_reports_decide', group: 'safety' },
    { code: 'huvela.safety.actions_manage', labelKey: 'huvela.safety.permissions.actions_manage', group: 'safety' },
    { code: 'huvela.safety.committee_view', labelKey: 'huvela.safety.permissions.committee_view', group: 'safety' },
    { code: 'huvela.safety.committee_manage', labelKey: 'huvela.safety.permissions.committee_manage', group: 'safety' },
    { code: 'huvela.safety.documents_manage', labelKey: 'huvela.safety.permissions.documents_manage', group: 'safety' },
    { code: 'huvela.safety.psychosocial_manage', labelKey: 'huvela.safety.permissions.psychosocial_manage', group: 'safety' },
    { code: 'huvela.safety.psychosocial_summary', labelKey: 'huvela.safety.psychosocial.summaryPermission', group: 'safety' },
    { code: 'huvela.safety.statistics_view', labelKey: 'huvela.safety.permissions.statistics_view', group: 'safety' },
    { code: 'huvela.safety.export', labelKey: 'huvela.safety.permissions.export', group: 'safety' },
    { code: 'huvela.safety.configure', labelKey: 'huvela.safety.permissions.configure', group: 'safety' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...SPECIALISTS],
  },
  navItems: [
    { section: 'me', order: 190, id: 'huvela-me-health-safety', labelKey: 'huvela.safety.nav.my_health_safety', to: '/huvela/me/health-safety', icon: 'i-lucide-hard-hat', permission: 'huvela.self.use' },
    { section: 'me', order: 210, id: 'huvela-me-report', labelKey: 'huvela.safety.nav.report', to: '/huvela/me/report', icon: 'i-lucide-siren', permission: 'huvela.self.use' },
    { section: 'team', order: 120, id: 'huvela-team-safety', labelKey: 'huvela.safety.nav.team_safety', to: '/huvela/team/safety', icon: 'i-lucide-hard-hat', permission: 'huvela.team.use' },
    { section: 'team', order: 130, id: 'huvela-team-psychosocial', labelKey: 'huvela.safety.psychosocial.summaryPermission', to: '/huvela/team/safety/psychosocial', icon: 'i-lucide-brain', permission: 'huvela.safety.psychosocial_summary' },
    {
      section: 'administration',
      order: 140,
      id: 'huvela-safety',
      labelKey: 'huvela.safety.nav.group',
      icon: 'i-lucide-hard-hat',
      permission: 'huvela.safety.view',
      children: [
        { id: 'huvela-safety-overview', labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety', icon: 'i-lucide-hard-hat', permission: 'huvela.safety.view' },
        { id: 'huvela-safety-exposure', labelKey: 'huvela.safety.nav.exposure', to: '/huvela/safety/exposure', icon: 'i-lucide-radiation', permission: 'huvela.safety.view' },
        { id: 'huvela-safety-requirements', labelKey: 'huvela.safety.nav.requirements', to: '/huvela/safety/requirements', icon: 'i-lucide-list-checks', permission: 'huvela.safety.view' },
        { id: 'huvela-safety-authorizations', labelKey: 'huvela.safety.nav.authorizations', to: '/huvela/safety/authorizations', icon: 'i-lucide-key-round', permission: 'huvela.safety.authorizations_manage' },
        { id: 'huvela-safety-equipment', labelKey: 'huvela.safety.nav.equipment', to: '/huvela/safety/equipment', icon: 'i-lucide-shirt', permission: 'huvela.safety.equipment_issue' },
        { id: 'huvela-safety-occurrences', labelKey: 'huvela.safety.nav.occurrences', to: '/huvela/safety/occurrences', icon: 'i-lucide-siren', permission: 'huvela.safety.occurrences_manage' },
        { id: 'huvela-safety-accident-reports', labelKey: 'huvela.safety.nav.accident_reports', to: '/huvela/safety/accident-reports', icon: 'i-lucide-file-warning', permission: 'huvela.safety.occurrences_manage' },
        { id: 'huvela-safety-actions', labelKey: 'huvela.safety.nav.actions', to: '/huvela/safety/actions', icon: 'i-lucide-list-todo', permission: 'huvela.safety.view' },
        { id: 'huvela-safety-inspections', labelKey: 'huvela.safety.nav.inspections', to: '/huvela/safety/inspections', icon: 'i-lucide-clipboard-check', permission: 'huvela.safety.view' },
        { id: 'huvela-safety-committee', labelKey: 'huvela.safety.nav.committee', to: '/huvela/safety/committee', icon: 'i-lucide-users', permission: 'huvela.safety.committee_view' },
        { id: 'huvela-safety-documents', labelKey: 'huvela.safety.nav.documents', to: '/huvela/safety/documents', icon: 'i-lucide-file-text', permission: 'huvela.safety.documents_manage' },
        { id: 'huvela-safety-psychosocial', labelKey: 'huvela.safety.nav.psychosocial', to: '/huvela/safety/psychosocial', icon: 'i-lucide-brain', permission: 'huvela.safety.psychosocial_manage' },
        { id: 'huvela-safety-statistics', labelKey: 'huvela.safety.nav.statistics', to: '/huvela/safety/statistics', icon: 'i-lucide-chart-column', permission: 'huvela.safety.statistics_view' },
      ],
    },
    { section: 'settings', order: 190, id: 'huvela-settings-health-safety', labelKey: 'huvela.safety.nav.settings', to: '/huvela/settings/health-safety', icon: 'i-lucide-hard-hat', permission: 'huvela.safety.configure' },
  ],
});
