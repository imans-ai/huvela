/**
 * eSocial Tabela 01 (Categorias de Trabalhadores) as Worker Categories: the category-to-kind table,
 * the one default per kind, what each category requires of the contract terms and what it takes
 * away from its kind's traits (ADR 0014 items 2 and 3). Pure; the
 * table itself is the dataset `people.worker-categories`.
 *
 * The kind follows the admission event the layout allows for the code (REGRA_COMPATIB_CATEG_EVENTO
 * of the S-1.3 rules): every category of S-2200 has an employment or statutory bond and is an
 * `employee`; the categories of S-2300 are workers without one (TSVE) and are spread over `intern`,
 * `officer`, `contractor` and `external_worker`. The cases that must hold:
 * apprentice, domestic, intermittent and temporary are categories of `employee`; the intern
 * (901) is an `intern`; the statutory director (721, 722) an `officer`; the autonomous worker (701)
 * a `contractor`.
 */
/** The core kinds (ADR 0014 item 3), as the `people` area declares them. */
export type RelationshipKind = 'employee' | 'intern' | 'officer' | 'contractor' | 'external_worker';

/** What a category takes away from its kind's traits (`false` only), as the `people` area declares it. */
export type TraitNarrowing = Readonly<Partial<Record<'onPayroll' | 'countsAsHeadcount' | 'tracksTime' | 'accruesLeave' | 'mayManage' | 'performance' | 'disciplinary', false>>>;

/** The kind of every code of Tabela 01, as published in S-1.3 (NT 07/2026 rev. 20/10/2026). */
export const CATEGORY_KINDS: Readonly<Record<string, RelationshipKind>> = {
  // Empregado e Trabalhador Temporário, all S-2200.
  101: 'employee',
  102: 'employee',
  103: 'employee',
  104: 'employee',
  105: 'employee',
  106: 'employee',
  107: 'employee',
  108: 'employee',
  111: 'employee',
  // Avulso: engaged through the port authority's labour pool or a union, never employed by the Legal Entity.
  // needs-validation: br.people.category-kinds
  201: 'external_worker',
  202: 'external_worker',
  // Agente Público: S-2200 codes are statutory or employment bonds; the S-2300 codes are office holders or assigned staff.
  301: 'employee',
  302: 'employee',
  303: 'employee',
  304: 'officer',
  305: 'officer',
  306: 'employee',
  307: 'employee',
  308: 'external_worker',
  309: 'employee',
  310: 'employee',
  311: 'external_worker',
  312: 'employee',
  313: 'contractor',
  314: 'employee',
  // Cessão: reported by the union or the receiving body, employed elsewhere.
  401: 'external_worker',
  410: 'external_worker',
  // Segurado Especial.
  501: 'external_worker',
  // Contribuinte Individual: self-employed people are contractors; directors, partners and elected office holders are officers.
  701: 'contractor',
  711: 'contractor',
  712: 'contractor',
  721: 'officer',
  722: 'officer',
  723: 'officer',
  731: 'contractor',
  734: 'contractor',
  738: 'contractor',
  741: 'contractor',
  751: 'officer',
  761: 'officer',
  771: 'officer',
  781: 'contractor',
  // Bolsista: interns, residents and scholarship holders, none employed.
  901: 'intern',
  902: 'intern',
  903: 'intern',
  904: 'intern',
  906: 'intern',
};

/**
 * The category a relationship of each kind gets when none is chosen. `officer` defaults to the
 * director without FGTS (722), since FGTS for a non-employee director is the company's option;
 * `external_worker` to the assigned worker (410), only so that the kind has a default: an
 * outsourced or agency worker is reported by their own employer, not by the Legal Entity.
 */
export const DEFAULT_CATEGORIES: Readonly<Record<RelationshipKind, string>> = {
  employee: '101',
  intern: '901',
  officer: '722', // needs-validation: br.people.category-kinds
  contractor: '701',
  external_worker: '410', // needs-validation: br.people.category-kinds
};

/** What a category asks of the contract terms, and the traits it takes away. */
export interface CategoryRule {
  readonly requiredFields: readonly string[];
  readonly narrows: TraitNarrowing;
}

const NONE: CategoryRule = { requiredFields: [], narrows: {} };

/**
 * The categories with rules of their own (CLT arts. 428 and 443, Lei 11.788/2008, Lei 6.019/1974):
 * the apprentice needs a training entity and a term, and does not manage; the intern needs a school
 * and a term; the temporary worker the client they are placed with and a term; the fixed-term
 * contracts of Lei 9.601/1998 and of Lei 11.718/2008 a term.
 */
const RULES: Readonly<Record<string, CategoryRule>> = {
  102: { requiredFields: ['plannedEnd'], narrows: {} },
  103: { requiredFields: ['plannedEnd', 'externalPartyId'], narrows: { mayManage: false } },
  105: { requiredFields: ['plannedEnd'], narrows: {} },
  106: { requiredFields: ['plannedEnd', 'externalPartyId'], narrows: {} },
  901: { requiredFields: ['plannedEnd', 'externalPartyId'], narrows: {} },
};

export const categoryRule = (code: string): CategoryRule => RULES[code] ?? NONE;

/** The kind of a Tabela 01 code, or `null` for a code the pack does not know. */
export const kindOfCategory = (code: string): RelationshipKind | null => CATEGORY_KINDS[code] ?? null;
