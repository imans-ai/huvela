/**
 * Reference defaults of operation group `exams` of the `occupational-health` area: `null`, or `{
 * items }` as in a module's `defaults.ts`, each item key starting with the group's name. Joined by
 * the area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.occupational_health.configure'] }),
  extendReferenceProfile({ profile: 'health_professional', version: 2, capabilities: ['huvela.occupational_health.view', 'huvela.occupational_health.exams_manage', 'huvela.occupational_health.determine', 'huvela.occupational_health.override', 'huvela.occupational_health.export', 'huvela.occupational_health.attestation_transcribe', 'huvela.safety.view'] }),
]);
