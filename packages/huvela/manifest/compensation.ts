import { defineManifestFragment } from './fragment';

/** Ordinary users: planner, nominating manager, and worker self-service. */
const EVERYONE = ['huvela.pay_reviews.plan', 'huvela.variable_pay.nominate', 'huvela.total_reward.view_own', 'huvela.benefit_choices.elect'] as const;
const SPECIALISTS = [
  'huvela.compensation.view', 'huvela.pay_structures.manage', 'huvela.pay_reviews.manage', 'huvela.variable_pay.manage',
  'huvela.benefit_choices.manage', 'huvela.pay_equity.view', 'huvela.people_cost.view', 'huvela.people_budget_plan.view',
] as const;
const ADMINISTRATORS = [
  'huvela.pay_structures.publish', 'huvela.pay_reviews.launch', 'huvela.pay_reviews.release', 'huvela.compensation.export',
  'huvela.variable_pay.classify', 'huvela.variable_pay.deliver', 'huvela.pay_equity.run', 'huvela.pay_equity.outliers',
  'huvela.people_budget.manage', 'huvela.compensation.configure', 'huvela.people_budget_plan.manage',
] as const;

/**
 * Manifest fragment of the `compensation` area: the Permissions and navigation. The Total Reward
 * Statement is self-only; the other capabilities do not open anyone else's pay without a Grant.
 *
 * The two class codes are not declared here: `huvela.compensation.read` is the access kernel's, and
 * `huvela.compensation_planning.read` is the access kernel's too (ADR 0061).
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-pay-benefits', team: 'huvela-team-pay-benefits', settings: 'huvela-settings-rewards' },
  permissions: [
    { code: 'huvela.total_reward.view_own', labelKey: 'huvela.compensation.rewards.permission', group: 'compensation' },
    { code: 'huvela.pay_reviews.plan', labelKey: 'huvela.compensation.permissions.pay_reviews_plan', group: 'compensation' },
    { code: 'huvela.variable_pay.nominate', labelKey: 'huvela.compensation.permissions.variable_pay_nominate', group: 'compensation' },
    { code: 'huvela.compensation.view', labelKey: 'huvela.compensation.permissions.compensation_view', group: 'compensation' },
    { code: 'huvela.pay_structures.manage', labelKey: 'huvela.compensation.permissions.pay_structures_manage', group: 'compensation' },
    { code: 'huvela.pay_reviews.manage', labelKey: 'huvela.compensation.permissions.pay_reviews_manage', group: 'compensation' },
    { code: 'huvela.variable_pay.manage', labelKey: 'huvela.compensation.permissions.variable_pay_manage', group: 'compensation' },
    { code: 'huvela.benefit_choices.manage', labelKey: 'huvela.compensation.permissions.benefit_choices_manage', group: 'compensation' },
    { code: 'huvela.benefit_choices.elect', labelKey: 'huvela.compensation.rewards.choices', group: 'compensation' },
    { code: 'huvela.pay_equity.view', labelKey: 'huvela.compensation.permissions.pay_equity_view', group: 'compensation' },
    { code: 'huvela.people_cost.view', labelKey: 'huvela.compensation.permissions.people_cost_view', group: 'compensation' },
    { code: 'huvela.pay_structures.publish', labelKey: 'huvela.compensation.permissions.pay_structures_publish', group: 'compensation' },
    { code: 'huvela.pay_reviews.launch', labelKey: 'huvela.compensation.permissions.pay_reviews_launch', group: 'compensation' },
    { code: 'huvela.pay_reviews.release', labelKey: 'huvela.compensation.permissions.pay_reviews_release', group: 'compensation' },
    { code: 'huvela.compensation.export', labelKey: 'huvela.compensation.permissions.compensation_export', group: 'compensation' },
    { code: 'huvela.variable_pay.classify', labelKey: 'huvela.compensation.permissions.variable_pay_classify', group: 'compensation' },
    { code: 'huvela.variable_pay.deliver', labelKey: 'huvela.compensation.permissions.variable_pay_deliver', group: 'compensation' },
    { code: 'huvela.pay_equity.run', labelKey: 'huvela.compensation.permissions.pay_equity_run', group: 'compensation' },
    { code: 'huvela.pay_equity.outliers', labelKey: 'huvela.compensation.permissions.pay_equity_outliers', group: 'compensation' },
    { code: 'huvela.people_budget.manage', labelKey: 'huvela.compensation.permissions.people_budget_manage', group: 'compensation' },
    { code: 'huvela.people_budget_plan.view', labelKey: 'huvela.compensation.cost.plan_view', group: 'compensation' },
    { code: 'huvela.people_budget_plan.manage', labelKey: 'huvela.compensation.cost.plan_manage', group: 'compensation' },
    { code: 'huvela.compensation.configure', labelKey: 'huvela.compensation.permissions.compensation_configure', group: 'compensation' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    // For me, after My pay (50) and My statements (60).
    { section: 'me', order: 70, id: 'huvela-me-variable', labelKey: 'huvela.compensation.nav.my_variable', to: '/huvela/me/variable', icon: 'i-lucide-trophy', permission: 'huvela.self.use' },
    // My team, after time off (20) and time (30).
    { section: 'team', order: 40, id: 'huvela-team-pay', labelKey: 'huvela.compensation.nav.team_pay', to: '/huvela/team/pay', icon: 'i-lucide-wallet', permission: 'huvela.team.use' },
    { section: 'team', order: 45, id: 'huvela-team-reviews', labelKey: 'huvela.compensation.reviews.nav.team_reviews', to: '/huvela/team/reviews', icon: 'i-lucide-trending-up', permission: 'huvela.pay_reviews.plan' },
    { section: 'team', order: 50, id: 'huvela-team-spot-awards', labelKey: 'huvela.compensation.nav.team_spot_awards', to: '/huvela/team/spot-awards', icon: 'i-lucide-award', permission: 'huvela.variable_pay.nominate' },
    // The Compensation and benefits specialist section.
    { section: 'compensation', order: 0, id: 'huvela-compensation', labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation', icon: 'i-lucide-wallet', permission: 'huvela.compensation.view' },
    {
      section: 'compensation',
      order: 10,
      id: 'huvela-compensation-architecture',
      labelKey: 'huvela.compensation.nav.architecture',
      icon: 'i-lucide-ruler',
      permission: 'huvela.compensation.view',
      children: [
        { id: 'huvela-compensation-grades', labelKey: 'huvela.compensation.nav.grades', to: '/huvela/compensation/grades', icon: 'i-lucide-layers', permission: 'huvela.compensation.view' },
        { id: 'huvela-compensation-structures', labelKey: 'huvela.compensation.nav.structures', to: '/huvela/compensation/structures', icon: 'i-lucide-ruler', permission: 'huvela.compensation.view' },
        { id: 'huvela-compensation-policies', labelKey: 'huvela.compensation.nav.policies', to: '/huvela/compensation/policies', icon: 'i-lucide-scale', permission: 'huvela.compensation.view' },
      ],
    },
    { section: 'compensation', order: 30, id: 'huvela-compensation-reviews', labelKey: 'huvela.compensation.nav.reviews', to: '/huvela/compensation/reviews', icon: 'i-lucide-trending-up', permission: 'huvela.pay_reviews.manage' },
    { section: 'compensation', order: 35, id: 'huvela-compensation-pay-changes', labelKey: 'huvela.compensation.structures.nav.pay_changes', to: '/huvela/compensation/pay-changes', icon: 'i-lucide-banknote', permission: 'huvela.pay_reviews.manage' },
    { section: 'compensation', order: 40, id: 'huvela-compensation-requests', labelKey: 'huvela.compensation.nav.requests', to: '/huvela/compensation/requests', icon: 'i-lucide-message-square-plus', permission: 'huvela.pay_reviews.manage' },
    { section: 'compensation', order: 50, id: 'huvela-compensation-variable', labelKey: 'huvela.compensation.nav.variable', to: '/huvela/compensation/variable', icon: 'i-lucide-target', permission: 'huvela.variable_pay.manage' },
    { section: 'compensation', order: 60, id: 'huvela-compensation-spot-awards', labelKey: 'huvela.compensation.nav.spot_awards', to: '/huvela/compensation/variable/spot-awards', icon: 'i-lucide-award', permission: 'huvela.variable_pay.manage' },
    {
      section: 'compensation',
      order: 70,
      id: 'huvela-compensation-benefits',
      labelKey: 'huvela.compensation.nav.benefits',
      icon: 'i-lucide-gift',
      permission: 'huvela.benefit_choices.manage',
      children: [
        { id: 'huvela-compensation-benefit-programs', labelKey: 'huvela.compensation.nav.benefit_programs', to: '/huvela/compensation/benefits', icon: 'i-lucide-gift', permission: 'huvela.benefit_choices.manage' },
        { id: 'huvela-compensation-choice-windows', labelKey: 'huvela.compensation.nav.choice_windows', to: '/huvela/compensation/benefits/windows', icon: 'i-lucide-calendar-range', permission: 'huvela.benefit_choices.manage' },
        { id: 'huvela-compensation-elections', labelKey: 'huvela.compensation.nav.elections', to: '/huvela/compensation/benefits/elections', icon: 'i-lucide-list-checks', permission: 'huvela.benefit_choices.manage' },
        { id: 'huvela-compensation-life-events', labelKey: 'huvela.compensation.nav.life_events', to: '/huvela/compensation/benefits/life-events', icon: 'i-lucide-baby', permission: 'huvela.benefit_choices.manage' },
      ],
    },
    { section: 'compensation', order: 80, id: 'huvela-compensation-equity', labelKey: 'huvela.compensation.nav.equity', to: '/huvela/compensation/equity', icon: 'i-lucide-scale', permission: 'huvela.pay_equity.view' },
    { section: 'compensation', order: 90, id: 'huvela-compensation-equity-reports', labelKey: 'huvela.compensation.nav.equity_reports', to: '/huvela/compensation/equity/reports', icon: 'i-lucide-file-chart-column', permission: 'huvela.pay_equity.run' },
    { section: 'compensation', order: 100, id: 'huvela-compensation-cost', labelKey: 'huvela.compensation.nav.cost', to: '/huvela/compensation/cost', icon: 'i-lucide-coins', permission: 'huvela.people_cost.view' },
    { section: 'compensation', order: 110, id: 'huvela-compensation-budgets', labelKey: 'huvela.compensation.nav.budgets', to: '/huvela/compensation/budgets', icon: 'i-lucide-piggy-bank', permission: 'huvela.people_budget_plan.view' },
    { section: 'settings', id: 'huvela-settings-compensation', labelKey: 'huvela.compensation.nav.settings', to: '/huvela/settings/compensation', icon: 'i-lucide-wallet', permission: 'huvela.compensation.configure' },
  ],
});
