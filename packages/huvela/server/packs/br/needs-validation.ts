/**
 * The `br` pack's needs-validation list for the people and organisation areas: one entry per point
 * that needs specialist validation and that the pack encodes. Each entry says the reading
 * implemented, where it comes from, and what a specialist must confirm. The code that implements a
 * reading carries the marker `needs-validation: <id>`; a test fails when a marker has no entry
 * here, or an entry no marker.
 *
 * Nothing here is legal advice. The pay and payroll datasets keep their entries beside them.
 */
import { BR_PAY_NEEDS_VALIDATION } from './pay/needs-validation';
import { BR_PEOPLE_RULES_NEEDS_VALIDATION } from './people/needs-validation';
import { BR_PAYROLL_NEEDS_VALIDATION } from './payroll/needs-validation';
import { BR_TIME_OFF_NEEDS_VALIDATION } from './time-off/needs-validation';
import { BR_AGENDA_NEEDS_VALIDATION } from './agenda/needs-validation';
import { BR_TIMECLOCK_NEEDS_VALIDATION } from './timeclock/needs-validation';

export interface NeedsValidation {
  /** `br.<area>.<topic>`, as the marker in code writes it. */
  readonly id: string;
  /** The open point it answers. */
  readonly point: string;
  /** What the pack does today. */
  readonly reading: string;
  /** Where the reading comes from. */
  readonly source: string;
  /** What a specialist must confirm before it is relied on. */
  readonly confirm: string;
}

const LAYOUT = 'eSocial leiautes S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), read on 2026-11-14';

export const BR_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.people.pis-rg-sent',
    point: 'Whether PIS/NIS and RG are still sent (S-2200, S-2300).',
    reading: 'The PIS/NIS (with its check digit) and the RG, CNH, RNM and passport are optional, non-unique schemes that no rule requires: the S-1.3 S-2200 and S-2300 layouts carry the worker\'s CPF and no NIS or identity-document field.',
    source: `${LAYOUT}: S-2200 and S-2300, group trabalhador.`,
    confirm: 'That no event of the layout in force, nor any other filing the customer makes (FGTS, benefits), still needs the NIS or an identity document, and whether the PIS should be required for employees admitted before the CPF became the only key.',
  },
  {
    id: 'br.people.numbering-without-bond',
    point: 'Registration-number rules for workers without an employment bond.',
    reading: 'Only `employee` relationships take a number from the Legal Entity\'s Registration Series; interns, officers, contractors and external workers take none, so that no one without an employment bond holds an employee-series number.',
    source: `${LAYOUT}: S-2300 matricula ("Preenchimento obrigatório se indRetif = [1]", 1 to 30 characters).`,
    confirm: 'S-1.3 asks for a matricula on an original S-2300: whether it may come from a separate series of its own (and the filing area must allocate it), and whether it must never collide with the employee series.',
  },
  {
    id: 'br.people.race-not-informed',
    point: 'The "not informed" code for race.',
    reading: 'A "prefer not to say" answer is recorded as racaCor 6 ("Não informado"); for an admission on or after 2024-04-22, where the layout refuses 6, the answer is flagged as refused by the filing instead of being replaced by another code.',
    source: `${LAYOUT}: S-2200 racaCor, values and validation.`,
    confirm: 'What the employer must send when a worker admitted on or after 2024-04-22 declines to declare race, and whether the declaration may then be required before the admission is filed.',
  },
  {
    id: 'br.people.transfer-codes',
    point: 'The admission types and termination motives for transfers inside a group and for succession.',
    reading: 'A group transfer is admission type 2 with termination motive 11; a succession is admission type 4 with motive 13; the consortium (3, 12) and the inapt successor (7, 43) are kept beside them.',
    source: `${LAYOUT}: S-2200 tpAdmissao and Tabela 19.`,
    confirm: 'Which fact (transfer, succession, new admission) applies to each case and the sequence of events it needs, before anything relies on the pairs.',
  },
  {
    id: 'br.people.person-fields',
    point: 'The mandatory person fields of S-2200 and S-2300.',
    reading: 'At a relationship\'s confirmation the pack requires the CPF and the civil-identity fields the S-1.3 layouts mark with occurrence 1 in both events: name, sex, education level, birth date, country of birth and nationality (race is a Statutory Declaration). Conditional fields (address, disability) are not required here.',
    source: `${LAYOUT}: S-2200 and S-2300, groups trabalhador and nascimento (occurrence column).`,
    confirm: 'The conditional fields (endereco, infoDeficiencia, estCiv) and the cases where each must be sent, before completeness blocks on them.',
  },
  {
    id: 'br.people.category-kinds',
    point: 'The Worker Categories of Tabela 01 whose kind is not evident, and the default category of each kind.',
    reading: 'Categories of S-2200 are employees; of the S-2300 categories, directors, partners and elected office holders are officers, self-employed and cooperative members contractors, casual dock workers, union officials and assigned workers external workers, scholarship holders interns. Defaults: 101, 901, 722, 701 and 410.',
    source: `${LAYOUT}: Tabela 01 and REGRA_COMPATIB_CATEG_EVENTO.`,
    confirm: 'The kind of the public-sector and cooperative categories (3XX of S-2300, 731 to 738, 751 to 781), the director default (with or without FGTS), and which category, if any, an outsourced or agency worker carries at the client (who files no admission for them).',
  },
  {
    id: 'br.people.term-limits',
    point: 'Intern and apprentice limits, and the term rules the pack encodes.',
    reading: 'Apprenticeship up to two years with no extension, beyond which it becomes indefinite; internship up to two years; temporary work 180 days with one extension of 90; trial 90 days and fixed term two years, one extension each. The exceptions for people with a disability are not modelled.',
    source: 'CLT arts. 428, 443, 445 and 451; Lei 11.788/2008 art. 11; Lei 6.019/1974.',
    confirm: 'The limits and their exceptions (disability, apprentice age), and what a passed limit turns the contract into.',
  },
  {
    id: 'br.people.compensable-increases',
    point: 'Which earlier increases a collective readjustment may offset (ADR 0170).',
    reading: 'Increases made for the reasons adjustment, collective_adjustment (an advance on the readjustment) and retention are marked compensable at the data-base; promotion, merit, lateral move, reorganization, conversion, extension and equity are not. The Collective Adjustment still applies only what its clause says.',
    source: 'No statute fixes it (absorção/compensação is the instrument\'s to define); the exclusions collective agreements usually list (promotion, merit, transfer, end of apprenticeship, equalisation).',
    confirm: 'The default exclusions to ship, whether an equity or a retention increase is usually offset, and whether a clause that names no exclusions should offset every spontaneous increase.',
  },
  ...BR_PEOPLE_RULES_NEEDS_VALIDATION,
  ...BR_PAY_NEEDS_VALIDATION,
  ...BR_PAYROLL_NEEDS_VALIDATION,
  ...BR_TIME_OFF_NEEDS_VALIDATION,
  ...BR_AGENDA_NEEDS_VALIDATION,
  ...BR_TIMECLOCK_NEEDS_VALIDATION,
];
