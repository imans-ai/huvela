import { defineManifestFragment } from './fragment';

const SPECIALISTS = ['huvela.obligations.view', 'huvela.obligations.manage', 'huvela.filings.approve'] as const;
const ADMINISTRATORS = ['huvela.obligations.configure'] as const;

/**
 * Manifest fragment of the `obligations` area (ADR 0053): the obligations worklist and filings in
 * Personnel administration; the calendar is the Agenda's.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { settings: 'huvela-settings-personnel' },
  permissions: [
    { code: 'huvela.obligations.view', labelKey: 'huvela.obligations.permissions.view', group: 'obligations' },
    { code: 'huvela.obligations.manage', labelKey: 'huvela.obligations.permissions.manage', group: 'obligations' },
    { code: 'huvela.filings.approve', labelKey: 'huvela.obligations.permissions.filings_approve', group: 'obligations' },
    { code: 'huvela.obligations.configure', labelKey: 'huvela.obligations.permissions.configure', group: 'obligations' },
  ],
  suggestedRoles: {
    owner: [...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...SPECIALISTS],
  },
  navItems: [
    { section: 'administration', order: 120, id: 'huvela-obligations', labelKey: 'huvela.obligations.nav.obligations', to: '/huvela/obligations', icon: 'i-lucide-calendar-check', permission: 'huvela.obligations.view' },
    { section: 'administration', order: 122, id: 'huvela-obligations-filings', labelKey: 'huvela.obligations.nav.filings', to: '/huvela/obligations/filings', icon: 'i-lucide-file-up', permission: 'huvela.obligations.view' },
    { section: 'settings', order: 130, id: 'huvela-settings-obligations', labelKey: 'huvela.obligations.nav.settings', to: '/huvela/settings/obligations', icon: 'i-lucide-calendar-cog', permission: 'huvela.obligations.configure' },
  ],
});
