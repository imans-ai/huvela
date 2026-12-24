import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `tasks` kernel module (ADR 0007): `huvela.tasks.use` (see and complete the
 * Tasks assigned to you, see the Checklists you are on) for viewers, editors and owners, and
 * `huvela.tasks.manage` (the Task Templates, reassigning a Task) for owners. Settings row: the
 * read-only list of Task Templates. The Task page is reached from the Inbox, the notices and the
 * area's pages, so it has no row of its own.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-access-workflows' },
  permissions: [
    { code: 'huvela.tasks.use', labelKey: 'huvela.tasks.permissions.use', group: 'self' },
    { code: 'huvela.tasks.manage', labelKey: 'huvela.tasks.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: ['huvela.tasks.use', 'huvela.tasks.manage'],
    editor: ['huvela.tasks.use'],
    viewer: ['huvela.tasks.use'],
  },
  navItems: [
    {
      section: 'settings',
      order: 56,
      id: 'huvela-tasks-templates',
      labelKey: 'huvela.tasks.nav.templates',
      to: '/huvela/settings/tasks',
      icon: 'i-lucide-list-todo',
      permission: 'huvela.tasks.manage',
    },
  ],
});
