import { defineManifestFragment } from './fragment';

const SPECIALISTS = [
  'huvela.issuance.perform',
  'huvela.issuance.pending_view',
  'huvela.issuance.confirm_on_behalf',
] as const;

/**
 * Manifest fragment of the `issuance` area: the Permissions and navigation. `huvela.self.use` and
 * `huvela.team.use` are declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', team: 'huvela-team-workplace' },
  permissions: [
    { code: 'huvela.issuance.perform', labelKey: 'huvela.issuance.permissions.perform', group: 'issuance' },
    { code: 'huvela.issuance.pending_view', labelKey: 'huvela.issuance.permissions.pending_view', group: 'issuance' },
    { code: 'huvela.issuance.confirm_on_behalf', labelKey: 'huvela.issuance.permissions.confirm_on_behalf', group: 'issuance' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS],
    admin: [...SPECIALISTS],
    editor: [...SPECIALISTS],
  },
  navItems: [
    { section: 'me', order: 200, id: 'huvela-me-received', labelKey: 'huvela.issuance.nav.my_received', to: '/huvela/me/received', icon: 'i-lucide-package-check', permission: 'huvela.self.use' },
    { section: 'team', order: 130, id: 'huvela-team-received', labelKey: 'huvela.issuance.nav.team_received', to: '/huvela/team/received', icon: 'i-lucide-package-check', permission: 'huvela.team.use' },
    {
      section: 'people',
      order: 110,
      id: 'huvela-issuance',
      labelKey: 'huvela.issuance.nav.group',
      icon: 'i-lucide-package-check',
      permission: 'huvela.issuance.perform',
      children: [
        { id: 'huvela-issuance-counter', labelKey: 'huvela.issuance.nav.counter', to: '/huvela/issuance', icon: 'i-lucide-hand-helping', permission: 'huvela.issuance.perform' },
        { id: 'huvela-issuance-pending', labelKey: 'huvela.issuance.nav.pending', to: '/huvela/issuance/pending', icon: 'i-lucide-clock', permission: 'huvela.issuance.pending_view' },
      ],
    },
  ],
});
