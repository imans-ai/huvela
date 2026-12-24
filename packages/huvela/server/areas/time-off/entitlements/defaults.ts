/**
 * Reference defaults of operation group `entitlements` of the `time-off` area (the way the access
 * entry point documents): the leave administrator, a new reference Access Profile, and the time-off
 * codes the existing profiles of the log's table carry. Joined by the area's `defaults.ts`; every
 * item key starts with the group's name.
 *
 * - `time-off.leave_administrator` (new): the HR generalist's time-off codes plus override,
 *   backdate, balance adjustment and export, with the DP calendar (`huvela.agenda.view`, which the
 *   agenda kernel leaves to this profile, and `huvela.agenda.manage`); classes `time` and
 *   `health_occupational`. The balance-adjustment route names it.
 * - `hr_generalist`: view, manage and program, with `time`.
 * - `payroll_analyst`: view and export, with `health_occupational` (it already has `time`).
 * - `administrator`: every time-off code (its classes already cover them).
 *
 * The worker's and the manager's own reads and writes need no profile: they go through the derived
 * rules of `huvela.time_off.request`.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';

export const LEAVE_ADMINISTRATOR = 'time-off.leave_administrator';

const VIEW = 'huvela.time_off.view';
const MANAGE = 'huvela.time_off.manage';
const PROGRAM = 'huvela.time_off.program';
const EXPORT = 'huvela.time_off.export';
const OVERRIDE = 'huvela.time_off.override';
const BACKDATE = 'huvela.time_off.backdate';
const BALANCES_ADJUST = 'huvela.time_off.balances_adjust';
const CONFIGURE = 'huvela.time_off.configure';
const CERTIFICATES_REVIEW = 'huvela.time_off.certificates_review';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: LEAVE_ADMINISTRATOR,
    labelKey: 'huvela.time_off_entitlements.profiles.leave_administrator',
    version: 1,
    capabilities: [VIEW, MANAGE, PROGRAM, OVERRIDE, BACKDATE, BALANCES_ADJUST, EXPORT, 'huvela.agenda.view', 'huvela.agenda.manage'],
    dataClasses: ['time', 'health_occupational'],
  }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [VIEW, MANAGE, PROGRAM], dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: [VIEW, EXPORT], dataClasses: ['health_occupational'] }),
  extendReferenceProfile({
    profile: 'administrator',
    version: 1,
    capabilities: [VIEW, MANAGE, PROGRAM, EXPORT, OVERRIDE, BACKDATE, BALANCES_ADJUST, CONFIGURE, CERTIFICATES_REVIEW],
  }),
].map(item => ({ ...item, key: `entitlements.${item.key}` })));
