import { defineManifestFragment } from './fragment';

const SPECIALISTS = [
  'huvela.insights.view',
  'huvela.insights.explore',
  'huvela.insights.views_share',
  'huvela.insights.workforce_view',
  'huvela.insights.export',
  'huvela.insights.alerts_manage',
  'huvela.insights.plans_manage',
  'huvela.insights.aggregate_guarded',
  'huvela.insights.aggregate_absence_health',
] as const;
const ADMINISTRATORS = [
  'huvela.insights.diversity_view',
  'huvela.insights.audit',
  'huvela.insights.configure',
] as const;

/**
 * Manifest fragment of the `insights` area: the Permissions and navigation, which are also those of
 * the `analytics` kernel. The App Kit takes only `<app>.<resource>.<action>`, so four-part codes
 * join their last two parts with an underscore: `huvela.insights.views_share`,
 * `huvela.insights.workforce_view`, `huvela.insights.alerts_manage`,
 * `huvela.insights.plans_manage`, `huvela.insights.aggregate_guarded`,
 * `huvela.insights.aggregate_absence_health`, `huvela.insights.diversity_view`. The manager lens
 * rides on `huvela.team.use`, the navigation fragment's. Board pages
 * (`/huvela/insights/boards/[code]`) and stored results (`/huvela/insights/results/[id]`) open from
 * the landing and from a cell, not from a row.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.insights.view', labelKey: 'huvela.insights.permissions.view', group: 'insights' },
    { code: 'huvela.insights.explore', labelKey: 'huvela.insights.permissions.explore', group: 'insights' },
    { code: 'huvela.insights.views_share', labelKey: 'huvela.insights.permissions.views_share', group: 'insights' },
    { code: 'huvela.insights.workforce_view', labelKey: 'huvela.insights.permissions.workforce_view', group: 'insights' },
    { code: 'huvela.insights.export', labelKey: 'huvela.insights.permissions.export', group: 'insights' },
    { code: 'huvela.insights.alerts_manage', labelKey: 'huvela.insights.permissions.alerts_manage', group: 'insights' },
    { code: 'huvela.insights.plans_manage', labelKey: 'huvela.insights.permissions.plans_manage', group: 'insights' },
    { code: 'huvela.insights.aggregate_guarded', labelKey: 'huvela.insights.permissions.aggregate_guarded', group: 'insights' },
    { code: 'huvela.insights.aggregate_absence_health', labelKey: 'huvela.insights.permissions.aggregate_absence_health', group: 'insights' },
    { code: 'huvela.insights.diversity_view', labelKey: 'huvela.insights.permissions.diversity_view', group: 'insights' },
    { code: 'huvela.insights.audit', labelKey: 'huvela.insights.permissions.audit', group: 'insights' },
    { code: 'huvela.insights.configure', labelKey: 'huvela.insights.permissions.configure', group: 'insights' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...SPECIALISTS],
  },
  navItems: [
    { section: 'team', order: 170, id: 'huvela-team-insights', labelKey: 'huvela.insights.nav.team_insights', to: '/huvela/team/insights', icon: 'i-lucide-chart-column', permission: 'huvela.team.use' },
    { section: 'insights', order: 10, id: 'huvela-insights-landing', labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights', icon: 'i-lucide-layout-dashboard', permission: 'huvela.insights.view' },
    { section: 'insights', order: 20, id: 'huvela-insights-explore', labelKey: 'huvela.insights.nav.explore', to: '/huvela/insights/explore', icon: 'i-lucide-compass', permission: 'huvela.insights.explore' },
    { section: 'insights', order: 30, id: 'huvela-insights-views', labelKey: 'huvela.insights.nav.views', to: '/huvela/insights/views', icon: 'i-lucide-bookmark', permission: 'huvela.insights.explore' },
    { section: 'insights', order: 40, id: 'huvela-insights-catalogue', labelKey: 'huvela.insights.nav.catalogue', to: '/huvela/insights/catalogue', icon: 'i-lucide-book-open', permission: 'huvela.insights.view' },
    { section: 'insights', order: 50, id: 'huvela-insights-workforce', labelKey: 'huvela.insights.nav.workforce', to: '/huvela/insights/workforce', icon: 'i-lucide-chart-no-axes-combined', permission: 'huvela.insights.workforce_view' },
    { section: 'insights', order: 60, id: 'huvela-insights-diversity', labelKey: 'huvela.insights.nav.diversity', to: '/huvela/insights/diversity', icon: 'i-lucide-chart-pie', permission: 'huvela.insights.diversity_view' },
    { section: 'insights', order: 70, id: 'huvela-insights-figures', labelKey: 'huvela.insights.nav.figures', to: '/huvela/insights/figures', icon: 'i-lucide-scale', permission: 'huvela.insights.view' },
    { section: 'insights', order: 80, id: 'huvela-insights-alerts', labelKey: 'huvela.insights.nav.alerts', to: '/huvela/insights/alerts', icon: 'i-lucide-bell-ring', permission: 'huvela.insights.alerts_manage' },
    { section: 'insights', order: 85, id: 'huvela-insights-deliveries', labelKey: 'huvela.insights.deliveries.title', to: '/huvela/insights/deliveries', icon: 'i-lucide-clock', permission: 'huvela.insights.explore' },
    { section: 'insights', order: 90, id: 'huvela-insights-action-plans', labelKey: 'huvela.insights.nav.action_plans', to: '/huvela/insights/action-plans', icon: 'i-lucide-list-checks', permission: 'huvela.insights.view' },
    { section: 'settings', order: 250, id: 'huvela-settings-insights', labelKey: 'huvela.insights.nav.settings', to: '/huvela/settings/insights', icon: 'i-lucide-chart-column', permission: 'huvela.insights.configure' },
    { section: 'governance', order: 110, id: 'huvela-governance-insights-log', labelKey: 'huvela.insights.nav.query_log', to: '/huvela/governance/insights-log', icon: 'i-lucide-scroll-text', permission: 'huvela.insights.audit' },
  ],
});
