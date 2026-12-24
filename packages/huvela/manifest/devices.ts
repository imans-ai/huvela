import { defineManifestFragment } from './fragment';

const ADMINISTRATORS = ['huvela.devices.manage'] as const;

/**
 * Manifest fragment of the `devices` kernel module (ADR 0173): the Devices page under Settings and
 * its Permission, `huvela.devices.manage` (enrol, rotate and revoke Devices; hand workers their PIN
 * codes and reset PINs in person, which also needs a Grant covering the worker). A Device itself
 * holds no Host Permission: what it may do is the Device Capabilities it was enrolled with.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.devices.manage', labelKey: 'huvela.devices.permissions.manage', group: 'settings' },
  ],
  suggestedRoles: {
    owner: [...ADMINISTRATORS],
    admin: [...ADMINISTRATORS],
  },
  navItems: [
    {
      section: 'settings',
      order: 84,
      id: 'huvela-settings-devices',
      labelKey: 'huvela.devices.nav.devices',
      to: '/huvela/settings/devices',
      icon: 'i-lucide-tablet-smartphone',
      permission: 'huvela.devices.manage',
    },
  ],
});
