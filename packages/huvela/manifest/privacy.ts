import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `privacy` kernel module (ADR 0011): its Permissions, all for owners. The
 * governance area owns the screens and their navigation.
 *
 * - `huvela.privacy.view`: read the processing record, the holds and the disposal batches.
 * - `huvela.privacy.manage`: set the per-Legal-Entity overlay, ask for a disposal proposal, export what
 *   Huvela holds about a Person.
 * - `huvela.disposal.approve`: approve (and execute) a disposal batch.
 * - `huvela.holds.manage`: place and lift Legal Holds.
 * - `huvela.restricted.view`: read a retained-restricted record, always with a logged reason.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.privacy.view', labelKey: 'huvela.privacy.permissions.view', group: 'governance' },
    { code: 'huvela.privacy.manage', labelKey: 'huvela.privacy.permissions.manage', group: 'governance' },
    { code: 'huvela.disposal.approve', labelKey: 'huvela.privacy.permissions.disposal_approve', group: 'governance' },
    { code: 'huvela.holds.manage', labelKey: 'huvela.privacy.permissions.holds_manage', group: 'governance' },
    { code: 'huvela.restricted.view', labelKey: 'huvela.privacy.permissions.restricted_view', group: 'governance' },
  ],
  suggestedRoles: {
    owner: ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.holds.manage', 'huvela.restricted.view'],
  },
});
