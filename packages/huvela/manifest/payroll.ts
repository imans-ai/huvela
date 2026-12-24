import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.payroll.view_own', 'huvela.payroll.ask'] as const;
const SPECIALISTS = ['huvela.payroll.view', 'huvela.payroll.prepare', 'huvela.payroll.exchange', 'huvela.payroll.publish'] as const;
const DECIDERS = ['huvela.payroll.approve', 'huvela.payroll.waive', 'huvela.payroll.reopen'] as const;
const ADMINISTRATORS = ['huvela.payroll.configure', 'huvela.payroll.switch_engine'] as const;

/**
 * Manifest fragment of the `payroll` area (ADR 0050, ADR 0052). Prepare and approve, exchange and
 * publish, waive and prepare are separate codes; the commands also exclude the preparer of a
 * revision. My statements and the Statement Questions use the person's own codes
 * `huvela.payroll.view_own` (read their published statements, workers and former workers) and
 * `huvela.payroll.ask` (ask a question about one), which every Role carries.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-pay-benefits', settings: 'huvela-settings-rewards' },
  permissions: [
    { code: 'huvela.payroll.view_own', labelKey: 'huvela.payroll.permissions.view_own', group: 'payroll' },
    { code: 'huvela.payroll.ask', labelKey: 'huvela.payroll.permissions.ask', group: 'payroll' },
    { code: 'huvela.payroll.view', labelKey: 'huvela.payroll.permissions.view', group: 'payroll' },
    { code: 'huvela.payroll.prepare', labelKey: 'huvela.payroll.permissions.prepare', group: 'payroll' },
    { code: 'huvela.payroll.exchange', labelKey: 'huvela.payroll.permissions.exchange', group: 'payroll' },
    { code: 'huvela.payroll.publish', labelKey: 'huvela.payroll.permissions.publish', group: 'payroll' },
    { code: 'huvela.payroll.approve', labelKey: 'huvela.payroll.permissions.approve', group: 'payroll' },
    { code: 'huvela.payroll.waive', labelKey: 'huvela.payroll.permissions.waive', group: 'payroll' },
    { code: 'huvela.payroll.reopen', labelKey: 'huvela.payroll.permissions.reopen', group: 'payroll' },
    { code: 'huvela.payroll.configure', labelKey: 'huvela.payroll.permissions.configure', group: 'payroll' },
    { code: 'huvela.payroll.switch_engine', labelKey: 'huvela.payroll.permissions.switch_engine', group: 'payroll' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...DECIDERS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...DECIDERS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 60, id: 'huvela-me-statements', labelKey: 'huvela.payroll.nav.my_statements', to: '/huvela/me/statements', icon: 'i-lucide-receipt-text', permission: 'huvela.self.use' },
    { section: 'administration', order: 100, id: 'huvela-payroll', labelKey: 'huvela.payroll.nav.runs', to: '/huvela/payroll', icon: 'i-lucide-calculator', permission: 'huvela.payroll.view' },
    { section: 'administration', order: 102, id: 'huvela-payroll-late-inputs', labelKey: 'huvela.payroll.nav.late_inputs', to: '/huvela/payroll/late-inputs', icon: 'i-lucide-history', permission: 'huvela.payroll.view' },
    { section: 'administration', order: 104, id: 'huvela-payroll-questions', labelKey: 'huvela.payroll.nav.questions', to: '/huvela/payroll/questions', icon: 'i-lucide-message-circle-question', permission: 'huvela.payroll.prepare' },
    { section: 'settings', order: 110, id: 'huvela-settings-payroll', labelKey: 'huvela.payroll.nav.settings', to: '/huvela/settings/payroll', icon: 'i-lucide-calculator', permission: 'huvela.payroll.configure' },
  ],
});
