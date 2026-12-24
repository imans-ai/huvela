import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.pay.view_own', 'huvela.pay.request_account'] as const;
const SPECIALISTS = ['huvela.pay.view', 'huvela.pay.manage'] as const;
const DECIDERS = ['huvela.pay.classify', 'huvela.pay.decide_account', 'huvela.pay.decide_floor_exception'] as const;
const ADMINISTRATORS = ['huvela.pay.configure'] as const;

/**
 * Manifest fragment of the `pay` area (ADR 0051). The decisions (classification, payment account,
 * floor exception) are codes of their own so that they never collapse into `huvela.pay.manage`. The
 * class codes `huvela.compensation.read`, `huvela.payroll_financial.read` and
 * `huvela.payroll_restricted.*` are the access kernel's and are not declared here; the Deduction
 * Authorisations page is gated on `huvela.payroll_restricted.read`. "My pay" is this area's page;
 * `compensation` contributes its sections to it. A worker asks for their own payment account change
 * with `huvela.pay.request_account` (the self rule). Rows of pages still to be built are
 * `disabled`.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-pay-benefits', settings: 'huvela-settings-rewards' },
  permissions: [
    { code: 'huvela.pay.view_own', labelKey: 'huvela.pay.permissions.view_own', group: 'pay' },
    { code: 'huvela.pay.request_account', labelKey: 'huvela.pay.permissions.request_account', group: 'pay' },
    { code: 'huvela.pay.view', labelKey: 'huvela.pay.permissions.view', group: 'pay' },
    { code: 'huvela.pay.manage', labelKey: 'huvela.pay.permissions.manage', group: 'pay' },
    { code: 'huvela.pay.classify', labelKey: 'huvela.pay.permissions.classify', group: 'pay' },
    { code: 'huvela.pay.decide_account', labelKey: 'huvela.pay.permissions.decide_account', group: 'pay' },
    { code: 'huvela.pay.decide_floor_exception', labelKey: 'huvela.pay.permissions.decide_floor_exception', group: 'pay' },
    { code: 'huvela.pay.configure', labelKey: 'huvela.pay.permissions.configure', group: 'pay' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...DECIDERS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...DECIDERS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 50, id: 'huvela-me-pay', labelKey: 'huvela.pay.nav.my_pay', to: '/huvela/me/pay', icon: 'i-lucide-wallet', permission: 'huvela.self.use' },
    {
      section: 'administration',
      order: 110,
      id: 'huvela-pay',
      labelKey: 'huvela.pay.nav.pay',
      icon: 'i-lucide-banknote',
      permission: 'huvela.pay.view',
      children: [
        { id: 'huvela-pay-recurring', labelKey: 'huvela.pay.nav.recurring', to: '/huvela/pay/recurring', icon: 'i-lucide-repeat', permission: 'huvela.pay.view' },
        { id: 'huvela-pay-authorisations', labelKey: 'huvela.pay.nav.authorisations', to: '/huvela/pay/authorisations', icon: 'i-lucide-file-check', permission: 'huvela.payroll_restricted.read' },
        { id: 'huvela-pay-oppositions', labelKey: 'huvela.pay.nav.oppositions', to: '/huvela/pay/oppositions', icon: 'i-lucide-hand', permission: 'huvela.protected.read' },
        { id: 'huvela-pay-classifications', labelKey: 'huvela.pay.nav.classifications', to: '/huvela/pay/classifications', icon: 'i-lucide-tags', permission: 'huvela.pay.view' },
        { id: 'huvela-pay-accounts', labelKey: 'huvela.pay.nav.accounts', to: '/huvela/pay/accounts', icon: 'i-lucide-landmark', permission: 'huvela.pay.decide_account' },
        { id: 'huvela-pay-adjustments', labelKey: 'huvela.pay.nav.adjustments', to: '/huvela/pay/adjustments', icon: 'i-lucide-trending-up', permission: 'huvela.pay.manage' },
      ],
    },
    { section: 'settings', order: 100, id: 'huvela-settings-pay', labelKey: 'huvela.pay.nav.settings', to: '/huvela/settings/pay', icon: 'i-lucide-banknote', permission: 'huvela.pay.configure' },
  ],
});
