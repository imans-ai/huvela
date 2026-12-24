import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `rules` kernel module.
 *
 * - Company Policies under Settings: `huvela.policies.view` for editors and owners (it also shows
 *   where a resolved value came from), `huvela.policies.manage` for owners.
 * - Collective Agreements under Personnel administration: `huvela.agreements.view` for editors and
 *   owners; `huvela.agreements.manage` (register agreements, scope and clauses, approve Clause
 *   Versions, ask the pack to propose, record individual agreements) and
 *   `huvela.agreements.confirm` (confirm Applicability Decisions) for owners.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-documents' },
  permissions: [
    { code: 'huvela.policies.view', labelKey: 'huvela.rules.permissions.view', group: 'settings' },
    { code: 'huvela.policies.manage', labelKey: 'huvela.rules.permissions.manage', group: 'settings' },
    { code: 'huvela.agreements.view', labelKey: 'huvela.agreements.permissions.view', group: 'administration' },
    { code: 'huvela.agreements.manage', labelKey: 'huvela.agreements.permissions.manage', group: 'administration' },
    { code: 'huvela.agreements.confirm', labelKey: 'huvela.agreements.permissions.confirm', group: 'administration' },
  ],
  suggestedRoles: {
    owner: ['huvela.policies.view', 'huvela.policies.manage', 'huvela.agreements.view', 'huvela.agreements.manage', 'huvela.agreements.confirm'],
    editor: ['huvela.policies.view', 'huvela.agreements.view'],
  },
  navItems: [
    {
      section: 'settings',
      order: 30,
      id: 'huvela-rules-policies',
      labelKey: 'huvela.rules.nav.policies',
      to: '/huvela/settings/policies',
      icon: 'i-lucide-scale',
      permission: 'huvela.policies.view',
    },
    {
      section: 'administration',
      order: 40,
      id: 'huvela-rules-agreements',
      labelKey: 'huvela.agreements.nav.agreements',
      to: '/huvela/administration/agreements',
      icon: 'i-lucide-handshake',
      permission: 'huvela.agreements.view',
    },
  ],
});
