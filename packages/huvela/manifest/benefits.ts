import { defineManifestFragment } from './fragment';

const SPECIALISTS = ['huvela.benefits.view', 'huvela.benefits.manage'] as const;
const ADMINISTRATORS = ['huvela.benefits.configure'] as const;

/**
 * Manifest fragment of the `benefits` area: the Permissions and navigation. `huvela.self.use` is
 * declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-pay-benefits', settings: 'huvela-settings-rewards' },
  permissions: [
    { code: 'huvela.benefits.view', labelKey: 'huvela.benefits.permissions.view', group: 'benefits' },
    { code: 'huvela.benefits.manage', labelKey: 'huvela.benefits.permissions.manage', group: 'benefits' },
    { code: 'huvela.benefits.configure', labelKey: 'huvela.benefits.permissions.configure', group: 'benefits' },
    { code: 'huvela.benefits.self', labelKey: 'huvela.benefits.permissions.self', group: 'benefits' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS, ...ADMINISTRATORS, 'huvela.benefits.self'],
    admin: [...SPECIALISTS, ...ADMINISTRATORS, 'huvela.benefits.self'],
    editor: [...SPECIALISTS, 'huvela.benefits.self'],
    viewer: ['huvela.benefits.self'],
  },
  navItems: [
    { section: 'me', order: 90, id: 'huvela-me-benefits', labelKey: 'huvela.benefits.nav.my_benefits', to: '/huvela/me/benefits', icon: 'i-lucide-heart-handshake', permission: 'huvela.benefits.self' },
    {
      section: 'compensation',
      order: 120,
      id: 'huvela-benefits',
      labelKey: 'huvela.benefits.nav.group',
      icon: 'i-lucide-gift',
      permission: 'huvela.benefits.view',
      children: [
        { id: 'huvela-benefits-overview', labelKey: 'huvela.benefits.nav.overview', to: '/huvela/benefits', icon: 'i-lucide-gift', permission: 'huvela.benefits.view' },
        { id: 'huvela-benefits-enrolments', labelKey: 'huvela.benefits.nav.enrolments', to: '/huvela/benefits/enrolments', icon: 'i-lucide-clipboard-list', permission: 'huvela.benefits.view' },
        { id: 'huvela-benefits-eligibility', labelKey: 'huvela.benefits.nav.eligibility', to: '/huvela/benefits/eligibility', icon: 'i-lucide-filter', permission: 'huvela.benefits.view' },
        { id: 'huvela-benefits-providers', labelKey: 'huvela.benefits.nav.providers', to: '/huvela/benefits/providers', icon: 'i-lucide-truck', permission: 'huvela.benefits.view' },
        { id: 'huvela-benefits-continuations', labelKey: 'huvela.benefits.nav.continuations', to: '/huvela/benefits/continuations', icon: 'i-lucide-history', permission: 'huvela.benefits.view' },
      ],
    },
    { section: 'settings', order: 120, id: 'huvela-settings-benefits', labelKey: 'huvela.benefits.nav.settings', to: '/huvela/settings/benefits', icon: 'i-lucide-gift', permission: 'huvela.benefits.configure' },
  ],
});
