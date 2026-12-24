import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `governance` area: its Permissions, all for owners, and the rows of the
 * Governance section.
 *
 * - `huvela.governance.view`: the Governance overview and reading requests, consents and incidents.
 * - `huvela.requests.manage`: open, export and close data-subject requests; record and withdraw
 *   consents. Exporting also needs the privacy kernel's `huvela.privacy.manage`.
 * - `huvela.incidents.manage`: record, assess, communicate and close incident records.
 * - `huvela.audit.view`: the audit trail, the access log, Evidence Chain verification and failed
 *   outbox deliveries.
 * - `huvela.ethics.handle`: the Ethics channel's handlers: configure the channel, read the Ethics
 *   Referrals other areas made and take them up. Nothing else reads a referral.
 *
 * The processing record, Legal Holds and disposal use the privacy kernel's Permissions; break-glass
 * episodes are the access kernel's page, linked from here.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.governance.view', labelKey: 'huvela.governance.permissions.view', group: 'governance' },
    { code: 'huvela.requests.manage', labelKey: 'huvela.governance.permissions.requests_manage', group: 'governance' },
    { code: 'huvela.incidents.manage', labelKey: 'huvela.governance.permissions.incidents_manage', group: 'governance' },
    { code: 'huvela.audit.view', labelKey: 'huvela.governance.permissions.audit_view', group: 'governance' },
    { code: 'huvela.ethics.handle', labelKey: 'huvela.governance.permissions.ethics_handle', group: 'governance' },
  ],
  suggestedRoles: {
    owner: ['huvela.governance.view', 'huvela.requests.manage', 'huvela.incidents.manage', 'huvela.audit.view', 'huvela.ethics.handle'],
  },
  navItems: [
    { section: 'governance', order: 0, id: 'huvela-governance', labelKey: 'huvela.governance.nav.overview', to: '/huvela/governance', icon: 'i-lucide-shield-check', permission: 'huvela.governance.view' },
    { section: 'governance', order: 10, id: 'huvela-governance-requests', labelKey: 'huvela.governance.nav.requests', to: '/huvela/governance/requests', icon: 'i-lucide-inbox', permission: 'huvela.governance.view' },
    { section: 'governance', order: 20, id: 'huvela-governance-incidents', labelKey: 'huvela.governance.nav.incidents', to: '/huvela/governance/incidents', icon: 'i-lucide-siren', permission: 'huvela.governance.view' },
    { section: 'governance', order: 25, id: 'huvela-governance-ethics', labelKey: 'huvela.governance.nav.ethics', to: '/huvela/governance/ethics', icon: 'i-lucide-message-square-warning', permission: 'huvela.ethics.handle' },
    { section: 'governance', order: 30, id: 'huvela-governance-consents', labelKey: 'huvela.governance.nav.consents', to: '/huvela/governance/consents', icon: 'i-lucide-badge-check', permission: 'huvela.governance.view' },
    { section: 'governance', order: 40, id: 'huvela-governance-registry', labelKey: 'huvela.governance.nav.registry', to: '/huvela/governance/registry', icon: 'i-lucide-book-open-check', permission: 'huvela.privacy.view' },
    { section: 'governance', order: 50, id: 'huvela-governance-holds', labelKey: 'huvela.governance.nav.holds', to: '/huvela/governance/holds', icon: 'i-lucide-lock', permission: 'huvela.privacy.view' },
    { section: 'governance', order: 60, id: 'huvela-governance-disposal', labelKey: 'huvela.governance.nav.disposal', to: '/huvela/governance/disposal', icon: 'i-lucide-trash-2', permission: 'huvela.privacy.view' },
    { section: 'governance', order: 70, id: 'huvela-governance-audit', labelKey: 'huvela.governance.nav.audit', to: '/huvela/governance/audit', icon: 'i-lucide-scroll-text', permission: 'huvela.audit.view' },
    { section: 'governance', order: 80, id: 'huvela-governance-access-log', labelKey: 'huvela.governance.nav.access_log', to: '/huvela/governance/access-log', icon: 'i-lucide-eye', permission: 'huvela.audit.view' },
    { section: 'governance', order: 90, id: 'huvela-governance-health', labelKey: 'huvela.governance.nav.health', to: '/huvela/governance/health', icon: 'i-lucide-activity', permission: 'huvela.audit.view' },
    { section: 'governance', order: 100, id: 'huvela-governance-break-glass', labelKey: 'huvela.governance.nav.break_glass', to: '/huvela/settings/access/break-glass', icon: 'i-lucide-key-round', permission: 'huvela.access.break_glass' },
  ],
});
