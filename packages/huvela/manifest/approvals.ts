import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `approvals` kernel module (ADR 0007): `huvela.approvals.decide` (decide,
 * read a case one is on, name one's Substitutes) for viewers, editors and owners, and
 * `huvela.approvals.manage` (Route Variants, every case, reassignment, Substitutes for others) for
 * owners. Settings rows: approval routes, the cases, Substitutes. For me row: While I am away,
 * under `huvela.self.use` (the navigation fragment's). The decision panel is reached from the Inbox
 * and the notices, so it has no row of its own.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', settings: 'huvela-settings-access-workflows' },
  permissions: [
    { code: 'huvela.approvals.decide', labelKey: 'huvela.approvals.permissions.decide', group: 'self' },
    { code: 'huvela.approvals.manage', labelKey: 'huvela.approvals.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.approvals.decide', 'huvela.approvals.manage'],
    editor: ['huvela.approvals.decide'],
    viewer: ['huvela.approvals.decide'],
  },
  navItems: [
    {
      section: 'me',
      order: 90,
      id: 'huvela-me-away',
      labelKey: 'huvela.approvals.nav.away',
      to: '/huvela/me/away',
      icon: 'i-lucide-plane',
      permission: 'huvela.self.use',
    },
    {
      section: 'settings',
      order: 50,
      id: 'huvela-approvals-routes',
      labelKey: 'huvela.approvals.nav.routes',
      to: '/huvela/settings/approvals',
      icon: 'i-lucide-route',
      permission: 'huvela.approvals.manage',
    },
    {
      section: 'settings',
      order: 52,
      id: 'huvela-approvals-cases',
      labelKey: 'huvela.approvals.nav.cases',
      to: '/huvela/settings/approvals/cases',
      icon: 'i-lucide-list-checks',
      permission: 'huvela.approvals.manage',
    },
    {
      section: 'settings',
      order: 54,
      id: 'huvela-approvals-substitutes',
      labelKey: 'huvela.approvals.nav.substitutes',
      to: '/huvela/settings/approvals/substitutes',
      icon: 'i-lucide-user-round-check',
      permission: 'huvela.approvals.decide',
    },
  ],
});
