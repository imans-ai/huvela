/**
 * The guardrails of the non-employee Relationship Kinds (ADR 0014 item 4). Pure, and with no
 * switch: no setting, pack or Worker Category turns one off.
 *
 * A `contractor` (an individual engaged directly or through their own company) and an
 * `external_worker` (employed by an agency or a provider and working at the Legal Entity) are
 * Employment Relationships of the Legal Entity that engages them, but the product never lets a
 * company treat them as employees:
 *
 * - no number from the employee Registration Series, whatever the pack declares;
 * - an External Party is the employer of record, required for an external worker;
 * - no Reporting Line: a Contract Coordinator (a relationship of the same Legal Entity, of an
 *   employment kind) is recorded instead, and confers no approval right, no team and no population;
 * - not on payroll, no leave accrual, no performance or disciplinary processes, may not manage:
 *   the kind's traits in `../../core/domain/traits.ts`, all off, which a Worker Category can only
 *   narrow, so no pack can give them back;
 * - copy that follows the kind and never says hire, employee or registration number.
 *
 * The other kinds keep their own rules: an intern names its school, an apprentice its training
 * entity, when the pack's Worker Category requires them.
 */
import { KIND_TRAITS, type RelationshipKind } from '../../core/domain/traits';
import type { ExternalPartyRole } from './parties';

/** The kinds the guardrails apply to. */
export const NON_EMPLOYEE_KINDS = ['contractor', 'external_worker'] as const satisfies readonly RelationshipKind[];
export type NonEmployeeKind = (typeof NON_EMPLOYEE_KINDS)[number];

export const isNonEmployeeKind = (kind: RelationshipKind): kind is NonEmployeeKind => (NON_EMPLOYEE_KINDS as readonly RelationshipKind[]).includes(kind);

/**
 * Which series a kind is numbered from: the pack's policy, except that a non-employee kind never
 * takes a number from the employee series (a contractor numbered among employees is evidence of
 * employment; round 2).
 */
export function numberingFor(kind: RelationshipKind, packPolicy: 'series' | 'none'): 'series' | 'none' {
  return isNonEmployeeKind(kind) ? 'none' : packPolicy;
}

/** The fact groups a kind may never carry: a non-employee relationship has no Reporting Line. */
export function refusedGroupsFor(kind: RelationshipKind): readonly string[] {
  return isNonEmployeeKind(kind) ? ['reporting_line'] : [];
}

/**
 * The fact groups a kind may carry but is never asked for: a contractor or an external worker is
 * placed at a site (the work setting) and need not hold a unit and a Job of the Legal Entity, which
 * would read as integration into its organisation (one of the indicators a Classification Review
 * asks about). When an Assignment is given, its own rules apply.
 */
export function optionalGroupsFor(kind: RelationshipKind): readonly string[] {
  return isNonEmployeeKind(kind) ? ['assignment'] : [];
}

/** Whether a relationship of this kind may be a manager, a Unit Head or an Acting Manager. */
export const mayManageKind = (kind: RelationshipKind): boolean => !isNonEmployeeKind(kind) && KIND_TRAITS[kind].mayManage;

/** Whether a relationship of this kind may be someone's Contract Coordinator: employment kinds only. */
export const mayCoordinate = (kind: RelationshipKind): boolean => !isNonEmployeeKind(kind);

/** What the contract terms of a kind ask about the External Party. */
export interface ExternalPartyRule {
  /** Whether an External Party must be named (the kind requires it, or the Worker Category does). */
  readonly required: boolean;
  /** The roles the named External Party must hold one of; empty: any role. */
  readonly roles: readonly ExternalPartyRole[];
}

/**
 * The External Party a kind names: the agency or provider that employs an external worker
 * (required), the contractor's own company (optional: a contractor may be engaged directly), the
 * school of an intern and, for an employee, the training entity of an apprentice or the client of
 * a temporary worker, when the pack's Worker Category requires one.
 */
export function externalPartyRule(kind: RelationshipKind, requiredByCategory: boolean): ExternalPartyRule {
  switch (kind) {
    case 'external_worker':
      return { required: true, roles: ['agency', 'provider'] };
    case 'contractor':
      return { required: requiredByCategory, roles: ['contractor_company'] };
    case 'intern':
      return { required: requiredByCategory, roles: ['school', 'agency'] };
    case 'employee':
      return { required: requiredByCategory, roles: [] };
    case 'officer':
      return { required: requiredByCategory, roles: [] };
  }
}

/** Whether a kind records a Contract Coordinator: required for non-employee kinds, refused for the others. */
export const coordinatorRequired = (kind: RelationshipKind): boolean => isNonEmployeeKind(kind);

/** An intern's supervisor at the school is a natural-person External Party; no other kind names one. */
export const supervisorAllowed = (kind: RelationshipKind): boolean => kind === 'intern';

/**
 * Words the copy of a non-employee kind never uses (ADR 0014 item 4), in each locale's own terms.
 * The locale files of this group are checked against them (a test reads every value).
 */
export const REFUSED_WORDS: Readonly<Record<'en' | 'pt-br' | 'es', readonly string[]>> = {
  'en': ['hire', 'hiring', 'employee', 'registration number', 'employer'],
  'pt-br': ['admissão', 'admitir', 'contratação clt', 'empregado', 'funcionário', 'matrícula', 'empregador'],
  'es': ['contratación laboral', 'empleado', 'número de registro', 'legajo', 'empleador'],
};

/** Whether a piece of copy says something a non-employee kind must never be called (a plural counts too). */
export function usesRefusedWord(locale: keyof typeof REFUSED_WORDS, text: string): boolean {
  const folded = text.toLocaleLowerCase(locale);
  return REFUSED_WORDS[locale].some(word => new RegExp(`(^|[^\\p{L}])${word}(s|es)?([^\\p{L}]|$)`, 'u').test(folded));
}
