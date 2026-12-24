/**
 * Reference defaults of operation group `treatment` of the `worktime` area (the way the access
 * entry point documents). Joined by the area's `defaults.ts`; every item key starts with the
 * group's name.
 *
 * - The starter items of the justification-reason Catalog, each with a stable code the exports carry.
 * - The time administrator (`timeclock.time_administrator`, shipped by `timeclock`, earlier in boot
 *   order) gains `huvela.time.view` and `huvela.time.treat` with `time`: its holders are the time
 *   specialists the `worktime.treatment` route asks for a manager's request and for HR's `disregard`.
 * - The HR generalist gains the same two codes (the log's table), and the administrator both.
 *
 * The worker's and the manager's own requests need no profile: they go through the derived rules of
 * `huvela.time.request`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { STARTER_REASONS, justificationReason } from './catalogs';

/** The time administrator reference profile, shipped by `timeclock`. */
export const TIME_ADMINISTRATOR = 'timeclock.time_administrator';

const SPECIALIST = ['huvela.time.view', 'huvela.time.treat'];

export const defaults: ModuleDefaults = defineDefaults([
  ...catalogStarterItems(
    justificationReason,
    STARTER_REASONS.map(code => ({ code, labelKey: `huvela.worktime.treatment.reasons.${code}` })),
  ),
  extendReferenceProfile({ profile: TIME_ADMINISTRATOR, version: 1, capabilities: SPECIALIST, dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: SPECIALIST, dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: SPECIALIST }),
].map(item => ({ ...item, key: `treatment.${item.key}` })));
