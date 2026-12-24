import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.services.for_me'] as const;
const SPECIALISTS = ['huvela.services.handle', 'huvela.knowledge.write'] as const;
const ADMINISTRATORS = ['huvela.services.configure', 'huvela.services.report'] as const;

/**
 * Manifest fragment of the `services` area: the Permissions and navigation.
 * `huvela.services.for_me` is the catalogue's capability (open to former workers); every Role
 * suggests it. Appointments, Articles and reports are tabs of the Service desk, Articles and
 * booking for a person are routes with no row, and `/huvela/me/away` is the approvals kernel's.
 * `huvela.self.use` and `huvela.team.use` are declared by other fragments and only used here.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-talent' },
  permissions: [
    { code: 'huvela.services.for_me', labelKey: 'huvela.services.offer.permissions.for_me', group: 'services' },
    { code: 'huvela.services.handle', labelKey: 'huvela.services.permissions.handle', group: 'services' },
    { code: 'huvela.knowledge.write', labelKey: 'huvela.services.permissions.knowledge_write', group: 'services' },
    { code: 'huvela.services.configure', labelKey: 'huvela.services.permissions.configure', group: 'services' },
    { code: 'huvela.services.report', labelKey: 'huvela.services.permissions.report', group: 'services' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 220, id: 'huvela-me-services', labelKey: 'huvela.services.nav.my_services', to: '/huvela/me/services', icon: 'i-lucide-life-buoy', permission: 'huvela.self.use' },
    { section: 'me', order: 230, id: 'huvela-me-requests', labelKey: 'huvela.services.nav.my_requests', to: '/huvela/me/requests', icon: 'i-lucide-ticket', permission: 'huvela.self.use' },
    { section: 'talent', id: 'huvela-services', labelKey: 'huvela.services.nav.desk', to: '/huvela/services', icon: 'i-lucide-headset', permission: 'huvela.services.handle' },
    { section: 'settings', order: 200, id: 'huvela-settings-services', labelKey: 'huvela.services.nav.settings', to: '/huvela/settings/services', icon: 'i-lucide-life-buoy', permission: 'huvela.services.configure' },
  ],
});
