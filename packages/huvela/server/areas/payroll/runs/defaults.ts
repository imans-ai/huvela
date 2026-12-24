/**
 * Reference defaults of operation group `runs` of the `payroll` area, shipped the way the access
 * kernel documents:
 *
 * - The new reference profile **payroll approver** (`payroll.payroll_approver`): it decides runs,
 *   waives findings, reopens a run's lock and decides classifications, payment accounts and floor
 *   exceptions; it reads what it decides, so it carries the analyst's classes. Its holders are the
 *   approvers of `payroll.run_approval` and `pay.classification`.
 * - The payroll analyst gains the payroll codes it prepares and exchanges with (and `pay.view`).
 * - The administrator gains every payroll code, the class `payroll_restricted` among its classes.
 *
 * The external payroll processor profile and its dated Grant come with the processor's queue.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { PAYROLL_APPROVER_PROFILE } from '../../pay';

const ANALYST = ['huvela.payroll.view', 'huvela.payroll.prepare', 'huvela.payroll.exchange', 'huvela.payroll.publish', 'huvela.pay.view'];
const APPROVER = [
  'huvela.pay.view', 'huvela.payroll.view', 'huvela.payroll.approve', 'huvela.payroll.waive', 'huvela.payroll.reopen', 'huvela.pay.classify',
  'huvela.pay.decide_account', 'huvela.pay.decide_floor_exception', 'huvela.compensation.read', 'huvela.payroll_financial.read', 'huvela.payroll_restricted.read',
];
const ADMINISTRATOR = [...ANALYST, 'huvela.payroll.approve', 'huvela.payroll.waive', 'huvela.payroll.reopen', 'huvela.payroll.configure', 'huvela.pay.configure', 'huvela.pay.classify'];

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: PAYROLL_APPROVER_PROFILE,
    labelKey: 'huvela.payroll.runs.profiles.payroll_approver',
    version: 1,
    capabilities: APPROVER,
    dataClasses: ['directory', 'employment', 'personal_identity', 'protected', 'compensation', 'payroll_financial', 'payroll_restricted'],
  }),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: ANALYST }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ADMINISTRATOR, dataClasses: ['payroll_restricted'] }),
].map(item => ({ ...item, key: `runs.${item.key}` })));
