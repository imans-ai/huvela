import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.intranet.view', 'huvela.intranet.post', 'huvela.intranet.attest'] as const;
const SPECIALISTS = ['huvela.intranet.events_manage'] as const;
const ADMINISTRATORS = [
  'huvela.intranet.announce',
  'huvela.intranet.spaces_manage',
  'huvela.intranet.library_manage',
  'huvela.intranet.moderate',
  'huvela.intranet.readership_view',
] as const;
const OWNER_ONLY = [
  'huvela.intranet.configure',
  'huvela.intranet.boards_manage',
  'huvela.intranet.alert',
  'huvela.intranet.moderation_access',
  'huvela.intranet.moderation_approve',
] as const;

/**
 * Manifest fragment of the `intranet` area: the Permissions and navigation. The reader entry is one
 * row, **Intranet**, in the first group; the specialist pages sit in Engagement. The App Kit takes
 * only `<app>.<resource>.<action>`, so four-part codes (`huvela.intranet.spaces.manage`) join their
 * last two parts with an underscore. `huvela.audiences.use` is the audience kernel's;
 * `huvela.self.use` and `huvela.team.use` the navigation fragment's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace', team: 'huvela-team-workplace', settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.intranet.view', labelKey: 'huvela.intranet.permissions.view', group: 'intranet' },
    { code: 'huvela.intranet.post', labelKey: 'huvela.intranet.permissions.post', group: 'intranet' },
    { code: 'huvela.intranet.attest', labelKey: 'huvela.intranet.permissions.attest', group: 'intranet' },
    { code: 'huvela.intranet.events_manage', labelKey: 'huvela.intranet.permissions.events_manage', group: 'intranet' },
    { code: 'huvela.intranet.announce', labelKey: 'huvela.intranet.permissions.announce', group: 'intranet' },
    { code: 'huvela.intranet.spaces_manage', labelKey: 'huvela.intranet.permissions.spaces_manage', group: 'intranet' },
    { code: 'huvela.intranet.library_manage', labelKey: 'huvela.intranet.permissions.library_manage', group: 'intranet' },
    { code: 'huvela.intranet.moderate', labelKey: 'huvela.intranet.permissions.moderate', group: 'intranet' },
    { code: 'huvela.intranet.readership_view', labelKey: 'huvela.intranet.permissions.readership_view', group: 'intranet' },
    { code: 'huvela.intranet.configure', labelKey: 'huvela.intranet.permissions.configure', group: 'intranet' },
    { code: 'huvela.intranet.boards_manage', labelKey: 'huvela.intranet.permissions.boards_manage', group: 'intranet' },
    { code: 'huvela.intranet.alert', labelKey: 'huvela.intranet.permissions.alert', group: 'intranet' },
    { code: 'huvela.intranet.moderation_access', labelKey: 'huvela.intranet.permissions.moderation_access', group: 'intranet' },
    { code: 'huvela.intranet.moderation_approve', labelKey: 'huvela.intranet.communities.approve_access', group: 'intranet' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS, ...OWNER_ONLY],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'home', order: 30, id: 'huvela-intranet', labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed', icon: 'i-lucide-newspaper', permission: 'huvela.intranet.view' },
    { section: 'me', order: 280, id: 'huvela-me-confirmations', labelKey: 'huvela.intranet.nav.my_confirmations', to: '/huvela/me/confirmations', icon: 'i-lucide-check-check', permission: 'huvela.self.use' },
    { section: 'team', order: 180, id: 'huvela-team-confirmations', labelKey: 'huvela.intranet.announcements.nav.team_confirmations', to: '/huvela/team/confirmations', icon: 'i-lucide-list-checks', permission: 'huvela.team.use' },
    {
      section: 'talent',
      order: 50,
      id: 'huvela-intranet-admin',
      labelKey: 'huvela.intranet.nav.group',
      icon: 'i-lucide-newspaper',
      permission: 'huvela.intranet.announce',
      children: [
        { id: 'huvela-intranet-planning', labelKey: 'huvela.intranet.nav.planning', to: '/huvela/intranet/planning', icon: 'i-lucide-calendar-range', permission: 'huvela.intranet.announce' },
        { id: 'huvela-intranet-moderation', labelKey: 'huvela.intranet.nav.moderation', to: '/huvela/intranet/moderation', icon: 'i-lucide-shield-alert', permission: 'huvela.intranet.moderate' },
        { id: 'huvela-intranet-moderation-access', labelKey: 'huvela.intranet.nav.moderation_access', to: '/huvela/intranet/moderation-access', icon: 'i-lucide-key-round', permission: 'huvela.intranet.moderation_access' },
        { id: 'huvela-intranet-spaces', labelKey: 'huvela.intranet.nav.spaces', to: '/huvela/intranet/spaces', icon: 'i-lucide-layout-grid', permission: 'huvela.intranet.spaces_manage' },
        { id: 'huvela-intranet-boards', labelKey: 'huvela.intranet.nav.boards', to: '/huvela/intranet/boards', icon: 'i-lucide-megaphone', permission: 'huvela.intranet.boards_manage' },
        { id: 'huvela-intranet-library', labelKey: 'huvela.intranet.nav.library', to: '/huvela/intranet/library', icon: 'i-lucide-library', permission: 'huvela.intranet.library_manage' },
      ],
    },
    { section: 'settings', order: 240, id: 'huvela-settings-intranet', labelKey: 'huvela.intranet.nav.settings', to: '/huvela/settings/intranet', icon: 'i-lucide-newspaper', permission: 'huvela.intranet.configure' },
  ],
});
