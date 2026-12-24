/**
 * Reference defaults of operation group `handoff` of the `worktime` area. Joined by the area's
 * `defaults.ts`; every item key starts with the group's name. The time administrator and the
 * payroll analyst gain `huvela.time.export` with `time` (the payroll analyst also
 * `huvela.time.view`): they read, accept and export the hand-off over their Grant's population. The
 * administrator gains the same code.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { EXPORT_CAPABILITY } from './kinds';

export const defaults: ModuleDefaults = defineDefaults([
  extendReferenceProfile({ profile: 'timeclock.time_administrator', version: 1, capabilities: [EXPORT_CAPABILITY], dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: ['huvela.time.view', EXPORT_CAPABILITY], dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [EXPORT_CAPABILITY] }),
].map(item => ({ ...item, key: `handoff.${item.key}` })));
