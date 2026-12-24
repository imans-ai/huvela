/**
 * Operation group `identity/protected` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the "Statutory and quota" tab of the Person Record (for holders of
 *   `huvela.protected.read` or `.manage` only); my Voluntary Self-identification on "For me › My
 *   privacy".
 * - `useProtectedRecord(personId)`, `useMySelfIdentification()` and the commands.
 */
import { registerRecordTab } from '../../frames';
import { registerPrivacySection } from '../personal-data';
import MySelfIdentificationSection from './MySelfIdentificationSection.vue';
import ProtectedTab from './ProtectedTab.vue';
import { PROTECTED_TAB } from './types';

registerRecordTab({ id: PROTECTED_TAB, labelKey: 'huvela.people.identity_protected.tab', order: 70, component: ProtectedTab });
registerPrivacySection({ id: 'identity-protected.self-identification', labelKey: 'huvela.people.identity_protected.self.title', order: 20, component: MySelfIdentificationSection });

export { MySelfIdentificationSection, ProtectedTab };
export {
  useMySelfIdentification, useProtectedRecord, useRecordDeclaration, useRecordQuotaEligibility, useRecordSelfIdentification, useWithdrawSelfIdentification,
} from './queries';
export type { DeclarationPayload, QuotaPayload, SelfIdentificationPayload } from './queries';
export { PROTECTED_TAB, QUOTA_COLORS } from './types';
export type {
  Declaration, DeclarationFieldView, EntityDeclarations, ProtectedRecord, QuotaEligibility, SelfIdentification, SelfIdentificationItem,
} from './types';
