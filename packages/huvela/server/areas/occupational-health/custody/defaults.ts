/**
 * Reference defaults of operation group `custody` of the `occupational-health` area: `null`, or `{
 * items }` as in a module's `defaults.ts`, each item key starting with the group's name. Joined by
 * the area's `defaults.ts`.
 */
import { DESIGNATED_REVIEWER, defineReferenceProfile } from '../../../kernel/access';

const capability = 'huvela.occupational_health.attestation_transcribe';
export const defaults = { items: [
  defineReferenceProfile({ key: 'occupational-health.attestation_reviewer', labelKey: 'huvela.occupational_health.attestation.reviewer', version: 1, capabilities: [capability], dataClasses: ['health_clinical'], constraints: DESIGNATED_REVIEWER }),
] };
