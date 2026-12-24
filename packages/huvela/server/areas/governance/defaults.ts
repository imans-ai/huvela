/**
 * The `governance` area's reference defaults: the starter items of the `governance.consent_purpose`
 * Catalog, genuinely optional processing an Organization commonly asks consent for: the person's
 * image in internal communication, an internal community, offers of partners, and a talent pool.
 * Insert-only, never overwriting the Organization's edits. Read by the composition root.
 */
import { catalogStarterItems } from '../../kernel/catalog';
import { defineDefaults } from '../../kernel/seeding';
import { STARTER_PURPOSES, consentPurpose } from './kinds';

export const defaults = defineDefaults(catalogStarterItems(consentPurpose, STARTER_PURPOSES.map(code => ({ code, labelKey: `huvela.governance.consents.purposes.${code}` }))));
