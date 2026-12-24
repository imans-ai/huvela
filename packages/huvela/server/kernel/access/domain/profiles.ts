/**
 * The eight default Access Profiles and the checks every profile version passes. Reference data:
 * inserted into every Organization by the module's defaults, never overwriting what a customer
 * changed.
 *
 * Capabilities of later sessions are added to these lists by new versions of the defaults.
 */
import type { DataClass } from '../index';
import type { ProfileConstraints } from './constraints';
import { ADMINISTRATOR_EXCLUDED } from './rules';

export interface DefaultProfile {
  readonly key: string;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /** Capabilities every Grant of the profile gives only as aggregates. */
  readonly aggregateEntitlements?: readonly string[];
  /** The Designated Reviewer constraints every Grant of the profile takes. */
  readonly constraints?: ProfileConstraints | null;
}

const HR_GENERALIST = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.org.view', 'huvela.org.manage',
  'huvela.import.prepare',
];
const PAYROLL_ANALYST = ['huvela.people.view', 'huvela.people.export', 'huvela.protected.read', 'huvela.compensation.read', 'huvela.payroll_financial.read'];
const HEALTH_PROFESSIONAL = ['huvela.people.view', 'huvela.health_occupational.read', 'huvela.health_clinical.read'];
const PRIVACY_OFFICER = ['huvela.people.view', 'huvela.people.retained_read', 'huvela.visibility.restrict', 'huvela.protected.read'];
const ADMINISTRATOR_ONLY = [
  'huvela.people.configure', 'huvela.import.commit', 'huvela.people.merge', 'huvela.registration_number.correct',
  'huvela.classification_review.manage', 'huvela.protected.manage', 'huvela.disciplinary.read', 'huvela.health_occupational.read',
];
const EVERY_CLASS: readonly DataClass[] = [
  'directory', 'employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'performance', 'recruitment', 'disciplinary',
  'health_occupational', 'health_clinical', 'protected', 'whistleblowing_identity',
];

const unique = (codes: readonly string[]) => [...new Set(codes)];

export const DEFAULT_PROFILES: readonly DefaultProfile[] = [
  {
    key: 'employee',
    capabilities: ['huvela.self.use', 'huvela.directory.view'],
    dataClasses: ['directory'],
  },
  {
    key: 'manager',
    capabilities: ['huvela.team.use', 'huvela.movements.request', 'huvela.directory.view'],
    dataClasses: ['directory', 'employment', 'time'],
  },
  {
    key: 'hr_generalist',
    capabilities: HR_GENERALIST,
    dataClasses: ['directory', 'employment', 'personal_identity'],
  },
  {
    key: 'payroll_analyst',
    capabilities: PAYROLL_ANALYST,
    dataClasses: ['directory', 'employment', 'personal_identity', 'protected', 'compensation', 'payroll_financial', 'time'],
  },
  {
    key: 'recruiter',
    capabilities: ['huvela.people.view', 'huvela.people.manage'],
    dataClasses: ['directory', 'personal_identity', 'recruitment'],
  },
  {
    key: 'health_professional',
    capabilities: HEALTH_PROFESSIONAL,
    dataClasses: ['directory', 'employment', 'health_occupational', 'health_clinical'],
  },
  {
    key: 'privacy_officer',
    capabilities: PRIVACY_OFFICER,
    dataClasses: ['directory', 'employment', 'personal_identity', 'protected'],
  },
  {
    key: 'administrator',
    capabilities: unique([
      'huvela.self.use', 'huvela.team.use', 'huvela.directory.view', 'huvela.movements.request', ...HR_GENERALIST, ...PAYROLL_ANALYST,
      ...PRIVACY_OFFICER, ...ADMINISTRATOR_ONLY,
    ]),
    dataClasses: EVERY_CLASS.filter(item => !ADMINISTRATOR_EXCLUDED.includes(item)),
  },
];

export const ADMINISTRATOR_KEY = 'administrator';

const CAPABILITY = /^huvela\.[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;

/** Why a profile version is refused, or null when it is valid. */
export function profileProblem(input: {
  key: string;
  capabilities: readonly string[];
  dataClasses: readonly DataClass[];
  aggregateEntitlements?: readonly string[];
}): 'no_capability' | 'capability_code' | 'entitlement_code' | 'administrator_classes' | null {
  if (input.capabilities.length === 0) return 'no_capability';
  if (!input.capabilities.every(code => CAPABILITY.test(code))) return 'capability_code';
  if (!(input.aggregateEntitlements ?? []).every(code => CAPABILITY.test(code))) return 'entitlement_code';
  if (input.key === ADMINISTRATOR_KEY && input.dataClasses.some(item => ADMINISTRATOR_EXCLUDED.includes(item))) return 'administrator_classes';
  return null;
}
