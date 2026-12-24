import { defineManifestFragment } from './fragment';

const SPECIALISTS = [
  'huvela.occupational_health.view',
  'huvela.occupational_health.exams_manage',
  'huvela.occupational_health.determine',
  'huvela.occupational_health.adaptation_manage',
  'huvela.occupational_health.attestation_transcribe',
  'huvela.occupational_health.quota_assess',
] as const;
const ADMINISTRATORS = [
  'huvela.occupational_health.override',
  'huvela.occupational_health.export',
  'huvela.occupational_health.configure',
] as const;

/**
 * Manifest fragment of the `occupational-health` area: the Permissions and navigation.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.occupational_health.view', labelKey: 'huvela.occupational_health.permissions.view', group: 'occupational-health' },
    { code: 'huvela.occupational_health.exams_manage', labelKey: 'huvela.occupational_health.permissions.exams_manage', group: 'occupational-health' },
    { code: 'huvela.occupational_health.determine', labelKey: 'huvela.occupational_health.permissions.determine', group: 'occupational-health' },
    { code: 'huvela.occupational_health.adaptation_manage', labelKey: 'huvela.occupational_health.permissions.adaptation_manage', group: 'occupational-health' },
    { code: 'huvela.occupational_health.attestation_transcribe', labelKey: 'huvela.occupational_health.permissions.attestation_transcribe', group: 'occupational-health' },
    { code: 'huvela.occupational_health.quota_assess', labelKey: 'huvela.occupational_health.permissions.quota_assess', group: 'occupational-health' },
    { code: 'huvela.occupational_health.override', labelKey: 'huvela.occupational_health.permissions.override', group: 'occupational-health' },
    { code: 'huvela.occupational_health.export', labelKey: 'huvela.occupational_health.permissions.export', group: 'occupational-health' },
    { code: 'huvela.occupational_health.configure', labelKey: 'huvela.occupational_health.permissions.configure', group: 'occupational-health' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...SPECIALISTS],
  },
  navItems: [
    {
      section: 'administration',
      order: 150,
      id: 'huvela-health',
      labelKey: 'huvela.occupational_health.nav.group',
      icon: 'i-lucide-stethoscope',
      permission: 'huvela.occupational_health.view',
      children: [
        { id: 'huvela-health-exams', labelKey: 'huvela.occupational_health.nav.exams', to: '/huvela/health/exams', icon: 'i-lucide-stethoscope', permission: 'huvela.occupational_health.view' },
        { id: 'huvela-health-determinations', labelKey: 'huvela.occupational_health.nav.determinations', to: '/huvela/health/determinations', icon: 'i-lucide-clipboard-pen', permission: 'huvela.occupational_health.determine' },
        { id: 'huvela-health-adaptation', labelKey: 'huvela.occupational_health.nav.adaptation', to: '/huvela/health/adaptation', icon: 'i-lucide-accessibility', permission: 'huvela.occupational_health.adaptation_manage' },
        { id: 'huvela-health-quota', labelKey: 'huvela.occupational_health.nav.quota', to: '/huvela/health/quota', icon: 'i-lucide-scale', permission: 'huvela.occupational_health.quota_assess' },
      ],
    },
  ],
});
