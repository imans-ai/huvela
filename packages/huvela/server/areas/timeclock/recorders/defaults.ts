/**
 * Reference defaults of operation group `recorders` of the `timeclock` area: the Access Profile
 * that manages Recorders and reads their journals, and the administrator's share of it. Joined by
 * the area's `defaults.ts`. The punch itself needs no profile: a worker punches under the self rule
 * of `huvela.timeclock.punch`, and reading a Recorder's marks needs a Grant naming
 * `huvela.timeclock.manage` with the `time` class (the specialist's reach).
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: 'timeclock.time_administrator',
    labelKey: 'huvela.timeclock.profiles.time_administrator',
    version: 1,
    capabilities: ['huvela.timeclock.manage'],
    dataClasses: ['directory', 'employment', 'time'],
  }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: ['huvela.timeclock.manage', 'huvela.timeclock.inspect'] }),
]);
