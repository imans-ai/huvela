/**
 * Reference defaults of operation group `results` of the `climate` area. Joined by the area's
 * `defaults.ts`.
 *
 * - The results reader profile (`climate.results_reader`): reads Releases within its Grant's scope
 *   (`huvela.climate_results.read`), for HR partners and executives. No Data Class: a Release names
 *   nobody. The HR generalist profile reads no results.
 */
import { defineReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { CLIMATE_RESULTS_READ, RESULTS_READER_PROFILE } from './kinds';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: RESULTS_READER_PROFILE,
    labelKey: 'huvela.climate.profiles.results_reader',
    version: 1,
    capabilities: [CLIMATE_RESULTS_READ],
    dataClasses: [],
  }),
].map(item => ({ ...item, key: `results.${item.key}` })));
