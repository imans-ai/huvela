/**
 * Reference defaults of operation group `committee` of the `safety` area: `null`, or `{ items }` as
 * in a module's `defaults.ts`, each item key starting with the group's name. Joined by the area's
 * `defaults.ts`.
 */
import { defineReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { committeeProfile } from './records';

const profile = defineReferenceProfile({ key: committeeProfile, labelKey: 'huvela.safetyCommittee.profile', version: 1,
  capabilities: ['huvela.safety.committee_view'], dataClasses: ['directory', 'employment'],
});
export const defaults = defineDefaults([{ ...profile, key: `committee.${profile.key}` }]);
