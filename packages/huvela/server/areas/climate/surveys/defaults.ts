/**
 * Reference defaults of operation group `surveys` of the `climate` area. Joined by the area's
 * `defaults.ts`.
 *
 * - The listening owner profile (`climate.listening_owner`): designs Surveys, keeps the Question
 *   Bank, opens and closes Rounds, reads and exports Releases and manages every Action Plan within
 *   its Grant's scope, and authors the Rounds' Audiences (`huvela.audiences.use`). No Data Class: a
 *   Release names nobody, and the profile reads no person's record.
 * - The HR generalist and the privacy officer see Surveys, Series and Rounds (`huvela.climate.view`),
 *   and no results or comments.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { AUDIENCES_USE } from '../../../kernel/audience';
import { defineDefaults } from '../../../kernel/seeding';
import { CLIMATE_MANAGE, CLIMATE_PLANS_MANAGE, CLIMATE_RESULTS_EXPORT, CLIMATE_RESULTS_READ, CLIMATE_VIEW, LISTENING_OWNER_PROFILE } from './kinds';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: LISTENING_OWNER_PROFILE,
    labelKey: 'huvela.climate.profiles.listening_owner',
    version: 1,
    capabilities: [CLIMATE_VIEW, CLIMATE_MANAGE, CLIMATE_RESULTS_READ, CLIMATE_RESULTS_EXPORT, CLIMATE_PLANS_MANAGE, AUDIENCES_USE],
    dataClasses: [],
  }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [CLIMATE_VIEW] }),
  extendReferenceProfile({ profile: 'privacy_officer', version: 1, capabilities: [CLIMATE_VIEW] }),
].map(item => ({ ...item, key: `surveys.${item.key}` })));
