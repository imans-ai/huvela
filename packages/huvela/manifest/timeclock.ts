import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `timeclock` area, the recorder: punching, managing Recorders, the
 * inspection export and the Program Registration (the formal claim, ADR 0040).
 * `huvela.timeclock.kiosk` is not declared: the kiosk's Device and its device principal are the
 * `devices` kernel's (ADR 0173), so it is not this area's. The For me
 * row opens the punch page.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { administration: 'huvela-admin-time-tools', me: 'huvela-me-time-attendance' },
  permissions: [
    { code: 'huvela.timeclock.punch', labelKey: 'huvela.timeclock.permissions.punch', group: 'time' },
    { code: 'huvela.timeclock.manage', labelKey: 'huvela.timeclock.permissions.manage', group: 'time' },
    { code: 'huvela.timeclock.inspect', labelKey: 'huvela.timeclock.permissions.inspect', group: 'time' },
    { code: 'huvela.timeclock.register', labelKey: 'huvela.timeclock.permissions.register', group: 'time' },
  ],
  suggestedRoles: {
    owner: ['huvela.timeclock.punch', 'huvela.timeclock.manage', 'huvela.timeclock.inspect', 'huvela.timeclock.register'],
    admin: ['huvela.timeclock.punch', 'huvela.timeclock.manage', 'huvela.timeclock.inspect', 'huvela.timeclock.register'],
    editor: ['huvela.timeclock.punch', 'huvela.timeclock.manage', 'huvela.timeclock.inspect'],
    viewer: ['huvela.timeclock.punch'],
  },
  navItems: [
    { section: 'me', order: 30, id: 'huvela-me-time', labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time', icon: 'i-lucide-clock', permission: 'huvela.self.use' },
    { section: 'administration', order: 32, id: 'huvela-time-recorders', labelKey: 'huvela.timeclock.recorders.nav', to: '/huvela/time/recorders', icon: 'i-lucide-hard-drive', permission: 'huvela.timeclock.manage' },
    { section: 'administration', order: 33, id: 'huvela-time-inspection', labelKey: 'huvela.timeclock.inspection.title', to: '/huvela/time/inspection', icon: 'i-lucide-search-check', permission: 'huvela.timeclock.inspect' },
  ],
});
