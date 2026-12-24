/**
 * The `issuance` area's reference defaults: `null`, or versioned, insert-only data applied on every
 * Organization. Read by the composition root.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../kernel/access';
import { defineDefaults } from '../../kernel/seeding';
import { storeroom } from './notices';

const capabilities = ['huvela.issuance.perform', 'huvela.issuance.pending_view', 'huvela.issuance.confirm_on_behalf', 'huvela.safety.equipment_issue'];
export const defaults = defineDefaults([
  defineReferenceProfile({ key: storeroom, labelKey: 'huvela.issuance.storeroom', version: 1, capabilities, dataClasses: ['directory', 'employment'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities }),
]);
