/**
 * Reference defaults of operation group `leaves` of the `time-off` area. Joined by the area's
 * `defaults.ts`; every item key starts with the group's name.
 *
 * - `time-off.medical_certificate_reviewer` (new): `huvela.time_off.view` and
 *   `huvela.time_off.certificates_review`, classes `time`, `health_occupational` and
 *   `health_clinical`. It is a Designated Reviewer profile (ADR 0152): every Grant of it ends
 *   within twelve months, leaves out the holder and the holder's reporting line, and gives nothing
 *   until the holder accepted the confidentiality Policy Document the Grant names. Nobody holds it
 *   until an administrator grants it.
 * - `health_professional`: the same two capabilities; the profile already carries the classes.
 */
import { DESIGNATED_REVIEWER, defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const MEDICAL_CERTIFICATE_REVIEWER = 'time-off.medical_certificate_reviewer';

const VIEW = 'huvela.time_off.view';
const CERTIFICATES_REVIEW = 'huvela.time_off.certificates_review';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: MEDICAL_CERTIFICATE_REVIEWER,
    labelKey: 'huvela.time_off.leaves.profiles.medical_certificate_reviewer',
    version: 1,
    capabilities: [VIEW, CERTIFICATES_REVIEW],
    dataClasses: ['time', 'health_occupational', 'health_clinical'],
    constraints: DESIGNATED_REVIEWER,
  }),
  extendReferenceProfile({ profile: 'health_professional', version: 1, capabilities: [VIEW, CERTIFICATES_REVIEW] }),
].map(item => ({ ...item, key: `leaves.${item.key}` })));
