import { defineManifestFragment } from './fragment';

const CLASS_PERMISSIONS = [
  'huvela.compensation.read', 'huvela.payroll_financial.read', 'huvela.disciplinary.read', 'huvela.health_occupational.read',
  'huvela.health_clinical.read', 'huvela.whistleblowing_identity.read', 'huvela.candidate_pay.read', 'huvela.talent.read',
] as const;

/** Class codes suggested to administrators and owners only. */
const ADMINISTRATOR_CLASS_PERMISSIONS = ['huvela.payroll_restricted.read', 'huvela.payroll_restricted.manage', 'huvela.talent.manage'] as const;

/**
 * Manifest fragment of the `access` kernel module (ADR 0008): the Settings pages for Access
 * Profiles, Grants, users and links, and break-glass, and their Permissions.
 *
 * - `huvela.access.view` and `huvela.access.manage`, for owners: managing access is giving access.
 * - `huvela.access.break_glass`, for editors and owners: necessary, never sufficient (the Grant is
 *   short, reasoned and reviewed).
 * - One Permission per sensitive Data Class but `protected`, whose two codes the people area
 *   declares. Suggested broadly (editor, admin, owner) because the narrowing happens in Grants: a
 *   class Permission alone exposes nobody's data.
 * - The other classes: `payroll_restricted` reads and changes (`.read`, `.manage`) and
 *   `talent.manage` for admin and owner; `candidate_pay` and `talent` reads with the other class
 *   codes; `compensation_planning.read` for every Role with a Person, viewer included, because a
 *   planner is an ordinary user who holds a temporary Grant (ADR 0061). The non-sensitive classes
 *   (`development`, `internal_content`, `intranet_activity`) have no code.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-access-workflows' },
  permissions: [
    { code: 'huvela.access.view', labelKey: 'huvela.access.permissions.view', group: 'settings' },
    { code: 'huvela.access.manage', labelKey: 'huvela.access.permissions.manage', group: 'settings' },
    { code: 'huvela.demo.switch', labelKey: 'huvela.access.personas.title', group: 'settings' },
    { code: 'huvela.access.break_glass', labelKey: 'huvela.access.permissions.break_glass', group: 'settings' },
    { code: 'huvela.compensation.read', labelKey: 'huvela.access.permissions.compensation_read', group: 'people' },
    { code: 'huvela.payroll_financial.read', labelKey: 'huvela.access.permissions.payroll_financial_read', group: 'people' },
    { code: 'huvela.disciplinary.read', labelKey: 'huvela.access.permissions.disciplinary_read', group: 'people' },
    { code: 'huvela.health_occupational.read', labelKey: 'huvela.access.permissions.health_occupational_read', group: 'people' },
    { code: 'huvela.health_clinical.read', labelKey: 'huvela.access.permissions.health_clinical_read', group: 'people' },
    { code: 'huvela.whistleblowing_identity.read', labelKey: 'huvela.access.permissions.whistleblowing_identity_read', group: 'people' },
    { code: 'huvela.payroll_restricted.read', labelKey: 'huvela.access.permissions.payroll_restricted_read', group: 'people' },
    { code: 'huvela.payroll_restricted.manage', labelKey: 'huvela.access.permissions.payroll_restricted_manage', group: 'people' },
    { code: 'huvela.compensation_planning.read', labelKey: 'huvela.access.permissions.compensation_planning_read', group: 'people' },
    { code: 'huvela.candidate_pay.read', labelKey: 'huvela.access.permissions.candidate_pay_read', group: 'people' },
    { code: 'huvela.talent.read', labelKey: 'huvela.access.permissions.talent_read', group: 'people' },
    { code: 'huvela.talent.manage', labelKey: 'huvela.access.permissions.talent_manage', group: 'people' },
  ],
  suggestedRoles: {
    owner: [
      'huvela.access.view', 'huvela.access.manage', 'huvela.access.break_glass', ...CLASS_PERMISSIONS, ...ADMINISTRATOR_CLASS_PERMISSIONS,
      'huvela.compensation_planning.read', 'huvela.demo.switch',
    ],
    admin: [...CLASS_PERMISSIONS, ...ADMINISTRATOR_CLASS_PERMISSIONS, 'huvela.compensation_planning.read', 'huvela.demo.switch'],
    editor: ['huvela.access.break_glass', ...CLASS_PERMISSIONS, 'huvela.compensation_planning.read'],
    viewer: ['huvela.compensation_planning.read'],
  },
  navItems: [
    {
      section: 'settings',
      order: 40,
      id: 'huvela-access-profiles',
      labelKey: 'huvela.access.nav.profiles',
      to: '/huvela/settings/access',
      icon: 'i-lucide-shield',
      permission: 'huvela.access.view',
    },
    {
      section: 'settings',
      order: 42,
      id: 'huvela-access-grants',
      labelKey: 'huvela.access.nav.grants',
      to: '/huvela/settings/access/grants',
      icon: 'i-lucide-key-round',
      permission: 'huvela.access.view',
    },
    {
      section: 'settings',
      order: 44,
      id: 'huvela-access-users',
      labelKey: 'huvela.access.nav.users',
      to: '/huvela/settings/access/users',
      icon: 'i-lucide-link',
      permission: 'huvela.access.view',
    },
    {
      section: 'settings',
      order: 46,
      id: 'huvela-access-break-glass',
      labelKey: 'huvela.access.nav.break_glass',
      to: '/huvela/settings/access/break-glass',
      icon: 'i-lucide-siren',
      permission: 'huvela.access.break_glass',
    },
  ],
});
