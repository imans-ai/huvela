import { defineManifestFragment } from './fragment';

const PLANNERS = ['huvela.rosters.plan', 'huvela.rosters.publish'] as const;
/**
 * The area's own codes for derived rules, held by every Role: a manager's acknowledgement of a
 * report's findings, the worker's and the manager's treatment requests, and asking an Overtime
 * Authorisation (the worker for themself, the manager for a report).
 */
const EVERYONE = ['huvela.time.acknowledge', 'huvela.time.request', 'huvela.time.review', 'huvela.overtime.request'] as const;
const SPECIALISTS = ['huvela.time.view', 'huvela.time.treat', 'huvela.time.close', 'huvela.time.export'] as const;
const ADMINISTRATORS = ['huvela.time.reopen', 'huvela.time.configure', 'huvela.hour_bank.adjust'] as const;

/**
 * Manifest fragment of the `worktime` area, the treatment program: rosters, treatment, closing, the
 * hand-off, the hour bank and configuration. `huvela.time.acknowledge` (a manager's acknowledgement
 * of a report's findings) and `huvela.time.request` (the worker's and the manager's treatment
 * requests) are the area's own codes for derived rules, held by every Role.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-time-attendance', team: 'huvela-team-time-attendance', settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.rosters.plan', labelKey: 'huvela.worktime.permissions.rosters_plan', group: 'time' },
    { code: 'huvela.rosters.publish', labelKey: 'huvela.worktime.permissions.rosters_publish', group: 'time' },
    { code: 'huvela.time.view', labelKey: 'huvela.worktime.permissions.time_view', group: 'time' },
    { code: 'huvela.time.treat', labelKey: 'huvela.worktime.permissions.time_treat', group: 'time' },
    { code: 'huvela.time.close', labelKey: 'huvela.worktime.permissions.time_close', group: 'time' },
    { code: 'huvela.time.export', labelKey: 'huvela.worktime.permissions.time_export', group: 'time' },
    { code: 'huvela.time.reopen', labelKey: 'huvela.worktime.permissions.time_reopen', group: 'time' },
    { code: 'huvela.time.configure', labelKey: 'huvela.worktime.permissions.time_configure', group: 'time' },
    { code: 'huvela.hour_bank.adjust', labelKey: 'huvela.worktime.permissions.hour_bank_adjust', group: 'time' },
    { code: 'huvela.time.acknowledge', labelKey: 'huvela.worktime.results.permissions.time_acknowledge', group: 'time' },
    { code: 'huvela.time.request', labelKey: 'huvela.worktime.treatment.permissions.time_request', group: 'time' },
    { code: 'huvela.time.review', labelKey: 'huvela.worktime.closing.permissions.review', group: 'time' },
    { code: 'huvela.overtime.request', labelKey: 'huvela.worktime.results.permissions.overtime_request', group: 'time' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...PLANNERS, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...PLANNERS, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...PLANNERS, ...SPECIALISTS],
    viewer: [...EVERYONE, ...PLANNERS],
  },
  navItems: [
    { section: 'team', order: 30, id: 'huvela-team-time', labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time', icon: 'i-lucide-clock', permission: 'huvela.team.use' },
    { section: 'team', order: 32, id: 'huvela-team-time-planning', labelKey: 'huvela.worktime.rosters.nav.planning', to: '/huvela/team/time/planning', icon: 'i-lucide-calendar-range', permission: 'huvela.rosters.plan' },
    { section: 'team', order: 33, id: 'huvela-team-time-sheets', labelKey: 'huvela.worktime.breadcrumbs.sheets', to: '/huvela/team/time/sheets', icon: 'i-lucide-file-check', permission: 'huvela.team.use' },
    { section: 'administration', order: 30, id: 'huvela-time', labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time', icon: 'i-lucide-clock', permission: 'huvela.time.view' },
    { section: 'me', order: 31, id: 'huvela-me-time-requests', labelKey: 'huvela.worktime.treatment.nav.my_requests', to: '/huvela/me/time/requests', icon: 'i-lucide-clipboard-pen', permission: 'huvela.self.use' },
    { section: 'team', order: 31, id: 'huvela-team-time-requests', labelKey: 'huvela.worktime.treatment.nav.team_requests', to: '/huvela/team/time/requests', icon: 'i-lucide-clipboard-check', permission: 'huvela.team.use' },
    { section: 'administration', order: 31, id: 'huvela-time-requests', labelKey: 'huvela.worktime.treatment.nav.requests', to: '/huvela/time/requests', icon: 'i-lucide-clipboard-list', permission: 'huvela.time.view' },
    { section: 'administration', navGroup: 'huvela-admin-time-tools', order: 33, id: 'huvela-time-exceptions', labelKey: 'huvela.worktime.results.nav.exceptions', to: '/huvela/time/exceptions', icon: 'i-lucide-triangle-alert', permission: 'huvela.time.view' },
    { section: 'administration', navGroup: 'huvela-admin-time-tools', order: 34, id: 'huvela-time-rosters', labelKey: 'huvela.worktime.rosters.nav.rosters', to: '/huvela/time/rosters', icon: 'i-lucide-calendar-range', permission: 'huvela.rosters.plan' },
    { section: 'administration', navGroup: 'huvela-admin-time-tools', order: 35, id: 'huvela-time-schedules', labelKey: 'huvela.worktime.arrangements.nav.schedules', to: '/huvela/time/schedules', icon: 'i-lucide-calendar-cog', permission: 'huvela.time.configure' },
    { section: 'settings', order: 70, id: 'huvela-settings-time', labelKey: 'huvela.worktime.nav.settings', to: '/huvela/settings/time', icon: 'i-lucide-clock-cog', permission: 'huvela.time.configure' },
  ],
});
