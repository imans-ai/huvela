/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the codes its reads go by.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const authorisationKind = defineSubjectKind('pay_authorisation');
export const oppositionKind = defineSubjectKind('pay_opposition');

/** The Deduction Authorisations page and its writes. */
export const RESTRICTED_READ = 'huvela.payroll_restricted.read';
export const RESTRICTED_MANAGE = 'huvela.payroll_restricted.manage';

/** The Opposition Records page (the records are `protected`). */
export const PROTECTED_READ = 'huvela.protected.read';
