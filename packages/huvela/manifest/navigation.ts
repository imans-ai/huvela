import { defineManifestFragment } from './fragment';

/**
 * The navigation fragment: the sections (compact navigation, ADR 1001) and the first rows of Home,
 * For me and My team.
 *
 * **Adding an item.** A module never edits this file. It adds a row to a section by id from its
 * own fragment (`manifest/<module>.ts`):
 *
 * ```ts
 * navItems: [{ section: 'people', id: 'huvela-people', labelKey: 'huvela.people.nav.people',
 *              to: '/huvela/people', icon: 'i-lucide-users', permission: 'huvela.people.view' }]
 * ```
 *
 * - `section` is one of the ids below; an unknown id fails at module evaluation.
 * - `permission` is required: the Host hides the row from a session without it (the Manifest
 *   test refuses a row without one).
 * - `order` is optional. The three views' own rows take `0`; leave gaps of ten (`10`, `20`) when
 *   a position matters (the Inbox is `10` in `home`); rows without one follow in fragment order.
 * - `navGroup` puts a leaf into a shared accordion row. The first child's position sets the
 *   group's position; the Host hides the group when no child is visible. Use `navGroupBySection`
 *   in a fragment when all its items in a section go into the same group.
 * - The page the row opens declares the same `permission` and, under a drill-down section,
 *   `section: '<id>'` in `definePageMeta`.
 *
 * A section with no item is left out of what the Host receives. The Host filters rows by
 * Permission only: a user who may open a section but has nothing in it sees the page's
 * explanatory "nothing here for you" state (`app/kernel/screens`), until a Host can filter
 * navigation per session.
 */
export const fragment = defineManifestFragment({
  sections: [
    // Home, Inbox and the Directory: no heading, always first.
    { id: 'home' },
    // The phone-first view of one's own data, and the manager's view of their reports. Each
    // calls lens-specific queries of the owning module, never a specialist page with a filter.
    { id: 'me', labelKey: 'huvela.nav.sections.me', icon: 'i-lucide-circle-user-round', drillDown: true },
    { id: 'team', labelKey: 'huvela.nav.sections.team', icon: 'i-lucide-users-round', drillDown: true },
    // Specialist drill-down sections, `/huvela/<area>/*`.
    { id: 'people', labelKey: 'huvela.nav.sections.people', icon: 'i-lucide-contact-round', drillDown: true },
    { id: 'administration', labelKey: 'huvela.nav.sections.administration', icon: 'i-lucide-briefcase-business', drillDown: true },
    { id: 'compensation', labelKey: 'huvela.nav.sections.compensation', icon: 'i-lucide-wallet', drillDown: true },
    { id: 'talent', labelKey: 'huvela.nav.sections.talent', icon: 'i-lucide-award', drillDown: true },
    { id: 'insights', labelKey: 'huvela.nav.sections.insights', icon: 'i-lucide-chart-column', drillDown: true },
    { id: 'settings', labelKey: 'huvela.nav.sections.settings', icon: 'i-lucide-settings', drillDown: true },
    { id: 'governance', labelKey: 'huvela.nav.sections.governance', icon: 'i-lucide-shield-check', drillDown: true },
  ],
  navGroups: [
    { section: 'me', id: 'huvela-me-personal', labelKey: 'huvela.nav.groups.personal', icon: 'i-lucide-id-card' },
    { section: 'me', id: 'huvela-me-time-attendance', labelKey: 'huvela.nav.groups.time_attendance', icon: 'i-lucide-clock' },
    { section: 'me', id: 'huvela-me-pay-benefits', labelKey: 'huvela.nav.sections.compensation', icon: 'i-lucide-wallet' },
    { section: 'me', id: 'huvela-me-development', labelKey: 'huvela.nav.groups.development', icon: 'i-lucide-trending-up' },
    { section: 'me', id: 'huvela-me-workplace', labelKey: 'huvela.nav.groups.workplace', icon: 'i-lucide-briefcase-business' },
    { section: 'team', id: 'huvela-team-time-attendance', labelKey: 'huvela.nav.groups.time_attendance', icon: 'i-lucide-clock' },
    { section: 'team', id: 'huvela-team-development', labelKey: 'huvela.nav.groups.development', icon: 'i-lucide-trending-up' },
    { section: 'team', id: 'huvela-team-pay-benefits', labelKey: 'huvela.nav.sections.compensation', icon: 'i-lucide-wallet' },
    { section: 'team', id: 'huvela-team-workplace', labelKey: 'huvela.nav.groups.workplace', icon: 'i-lucide-briefcase-business' },
    { section: 'administration', id: 'huvela-admin-time-tools', labelKey: 'huvela.nav.groups.time_tools', icon: 'i-lucide-clock' },
    { section: 'settings', id: 'huvela-settings-organization', labelKey: 'huvela.nav.groups.organization', icon: 'i-lucide-building-2' },
    { section: 'settings', id: 'huvela-settings-access-workflows', labelKey: 'huvela.nav.groups.access_workflows', icon: 'i-lucide-lock-keyhole' },
    { section: 'settings', id: 'huvela-settings-documents', labelKey: 'huvela.nav.groups.documents', icon: 'i-lucide-files' },
    { section: 'settings', id: 'huvela-settings-personnel', labelKey: 'huvela.nav.sections.administration', icon: 'i-lucide-briefcase-business' },
    { section: 'settings', id: 'huvela-settings-rewards', labelKey: 'huvela.nav.sections.compensation', icon: 'i-lucide-wallet' },
    { section: 'settings', id: 'huvela-settings-talent', labelKey: 'huvela.nav.sections.talent', icon: 'i-lucide-award' },
  ],
  navItems: [
    { section: 'home', order: 0, id: 'huvela-home', labelKey: 'huvela.nav.items.home', to: '/huvela', icon: 'i-lucide-house', permission: 'huvela.self.use' },
    { section: 'me', order: 0, id: 'huvela-me', labelKey: 'huvela.nav.items.me', to: '/huvela/me', icon: 'i-lucide-circle-user-round', permission: 'huvela.self.use' },
    { section: 'team', order: 0, id: 'huvela-team', labelKey: 'huvela.nav.items.team', to: '/huvela/team', icon: 'i-lucide-users-round', permission: 'huvela.team.use' },
  ],
  permissions: [
    { code: 'huvela.self.use', labelKey: 'huvela.nav.permissions.self_use', group: 'self' },
    { code: 'huvela.team.use', labelKey: 'huvela.nav.permissions.team_use', group: 'team' },
  ],
  suggestedRoles: {
    owner: ['huvela.self.use', 'huvela.team.use'],
    editor: ['huvela.self.use', 'huvela.team.use'],
    viewer: ['huvela.self.use', 'huvela.team.use'],
  },
});
