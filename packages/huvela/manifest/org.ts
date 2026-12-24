import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `org` area (ADR 0016): the Structure pages, one collapsible group in the
 * People section. The Positions page is offered to everyone with `huvela.org.view`; it explains
 * itself while position management is off. Declared complete.
 *
 * Company Values are the Catalog kind `org.company_value`: their Settings row opens that kind's
 * Catalog page, with the Catalog's Permissions.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-organization' },
  permissions: [
    { code: 'huvela.org.view', labelKey: 'huvela.org.permissions.view', group: 'org' },
    { code: 'huvela.org.manage', labelKey: 'huvela.org.permissions.manage', group: 'org' },
  ],
  suggestedRoles: {
    owner: ['huvela.org.view', 'huvela.org.manage'],
    admin: ['huvela.org.view', 'huvela.org.manage'],
    editor: ['huvela.org.view', 'huvela.org.manage'],
  },
  navItems: [
    {
      section: 'people',
      order: 80,
      id: 'huvela-org-structure',
      labelKey: 'huvela.org.nav.structure',
      icon: 'i-lucide-network',
      permission: 'huvela.org.view',
      children: [
        { id: 'huvela-org-units', labelKey: 'huvela.org.nav.units', to: '/huvela/org/units', icon: 'i-lucide-folder-tree', permission: 'huvela.org.view' },
        { id: 'huvela-org-jobs', labelKey: 'huvela.org.nav.jobs', to: '/huvela/org/jobs', icon: 'i-lucide-briefcase', permission: 'huvela.org.view' },
        { id: 'huvela-org-job-families', labelKey: 'huvela.org.nav.job_families', to: '/huvela/org/job-families', icon: 'i-lucide-folders', permission: 'huvela.org.view' },
        { id: 'huvela-org-job-levels', labelKey: 'huvela.org.nav.job_levels', to: '/huvela/org/job-levels', icon: 'i-lucide-signal', permission: 'huvela.org.view' },
        { id: 'huvela-org-cost-centres', labelKey: 'huvela.org.nav.cost_centres', to: '/huvela/org/cost-centres', icon: 'i-lucide-receipt', permission: 'huvela.org.view' },
        { id: 'huvela-org-positions', labelKey: 'huvela.org.nav.positions', to: '/huvela/org/positions', icon: 'i-lucide-layout-grid', permission: 'huvela.org.view' },
      ],
    },
    {
      section: 'settings',
      order: 51,
      id: 'huvela-org-company-values',
      labelKey: 'huvela.org.nav.company_values',
      to: '/huvela/settings/catalogs/org.company_value',
      icon: 'i-lucide-heart-handshake',
      permission: 'huvela.catalog.view',
    },
  ],
});
