import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.directory.view', 'huvela.movements.request'] as const;
const SPECIALISTS = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage',
  'huvela.protected.read', 'huvela.protected.manage',
] as const;
const ADMINISTRATORS = [
  'huvela.people.configure', 'huvela.people.merge', 'huvela.registration_number.correct', 'huvela.visibility.restrict',
  'huvela.classification_review.manage', 'huvela.people.retained_read',
] as const;

/**
 * Manifest fragment of the `people` area: the Permissions and navigation. `huvela.protected.read`
 * and `huvela.protected.manage` are the class codes of the `protected` Data Class (ADR 0008).
 * `huvela.self.use` and `huvela.team.use` stay the navigation fragment's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-personal', settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.directory.view', labelKey: 'huvela.people.permissions.directory_view', group: 'people' },
    { code: 'huvela.movements.request', labelKey: 'huvela.people.permissions.movements_request', group: 'people' },
    { code: 'huvela.people.view', labelKey: 'huvela.people.permissions.people_view', group: 'people' },
    { code: 'huvela.people.manage', labelKey: 'huvela.people.permissions.people_manage', group: 'people' },
    { code: 'huvela.people.export', labelKey: 'huvela.people.permissions.people_export', group: 'people' },
    { code: 'huvela.movements.manage', labelKey: 'huvela.people.permissions.movements_manage', group: 'people' },
    { code: 'huvela.protected.read', labelKey: 'huvela.people.permissions.protected_read', group: 'people' },
    { code: 'huvela.protected.manage', labelKey: 'huvela.people.permissions.protected_manage', group: 'people' },
    { code: 'huvela.people.configure', labelKey: 'huvela.people.permissions.people_configure', group: 'people' },
    { code: 'huvela.people.merge', labelKey: 'huvela.people.permissions.people_merge', group: 'people' },
    { code: 'huvela.registration_number.correct', labelKey: 'huvela.people.permissions.registration_number_correct', group: 'people' },
    { code: 'huvela.visibility.restrict', labelKey: 'huvela.people.permissions.visibility_restrict', group: 'people' },
    { code: 'huvela.classification_review.manage', labelKey: 'huvela.people.permissions.classification_review_manage', group: 'people' },
    { code: 'huvela.people.retained_read', labelKey: 'huvela.people.permissions.people_retained_read', group: 'people' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    // The first group, with Home (0) and the Inbox (10).
    { section: 'home', order: 20, id: 'huvela-directory', labelKey: 'huvela.people.nav.directory', to: '/huvela/directory', icon: 'i-lucide-book-user', permission: 'huvela.directory.view' },
    { section: 'me', order: 10, id: 'huvela-me-record', labelKey: 'huvela.people.nav.my_record', to: '/huvela/me/record', icon: 'i-lucide-id-card', permission: 'huvela.self.use' },
    { section: 'me', order: 20, id: 'huvela-me-privacy', labelKey: 'huvela.people.nav.my_privacy', to: '/huvela/me/privacy', icon: 'i-lucide-eye', permission: 'huvela.self.use' },
    { section: 'team', order: 10, id: 'huvela-team-requests', labelKey: 'huvela.people.nav.my_requests', to: '/huvela/team/requests', icon: 'i-lucide-send', permission: 'huvela.movements.request' },
    // The People specialist section; Imports (70) and Structure (80) come from `import` and `org`.
    { section: 'people', order: 10, id: 'huvela-people', labelKey: 'huvela.people.nav.people', to: '/huvela/people', icon: 'i-lucide-users', permission: 'huvela.people.view' },
    { section: 'people', order: 20, id: 'huvela-people-movements', labelKey: 'huvela.people.nav.movements', to: '/huvela/people/movements', icon: 'i-lucide-arrow-right-left', permission: 'huvela.movements.manage' },
    { section: 'people', order: 30, id: 'huvela-people-batches', labelKey: 'huvela.people.nav.batches', to: '/huvela/people/batches', icon: 'i-lucide-layers', permission: 'huvela.movements.manage' },
    { section: 'people', order: 40, id: 'huvela-people-reorganizations', labelKey: 'huvela.people.nav.reorganizations', to: '/huvela/people/reorganizations', icon: 'i-lucide-git-fork', permission: 'huvela.org.manage' },
    { section: 'people', order: 50, id: 'huvela-people-change-requests', labelKey: 'huvela.people.nav.change_requests', to: '/huvela/people/change-requests', icon: 'i-lucide-file-pen-line', permission: 'huvela.people.manage' },
    { section: 'people', order: 60, id: 'huvela-people-external-parties', labelKey: 'huvela.people.nav.external_parties', to: '/huvela/people/external-parties', icon: 'i-lucide-building-2', permission: 'huvela.people.manage' },
    { section: 'settings', id: 'huvela-settings-people', labelKey: 'huvela.people.nav.settings', to: '/huvela/settings/people', icon: 'i-lucide-user-cog', permission: 'huvela.people.configure' },
  ],
});
