/**
 * The `br` Country Pack's implementation of the `people.relationship` port, its declarative part
 * (ADR 0014 items 2 to 4). Registered from the `people` area's
 * `relationships/core` composition part.
 *
 * - **Worker Categories.** Every row of eSocial Tabela 01 (dataset `people.worker-categories`),
 *   each mapped to one kind with its dates, table version, required contract-term fields and
 *   trait narrowing (`domain/categories.ts`); one default per kind.
 * - **Contract types**: indefinite; the
 *   CLT fixed term (two years, one extension, otherwise indefinite, arts. 443, 445, 451); the trial
 *   (90 days, one extension, art. 445); the apprenticeship (two years, no extension, art. 428); the
 *   temporary work of Lei 6.019/1974 (180 days and one extension of 90); the internship (two years,
 *   Lei 11.788/2008 art. 11); a term without statutory limits for officers, contractors and
 *   external workers.
 * - **Numbering.** Only employees are numbered from the Legal Entity's Registration Series: a
 *   worker without an employment bond never holds an employee-series number.
 * - **Term-ending lead time.** 30 days.
 * - **No-show window**: a confirmed employee who never came in may still be cancelled up to 10
 *   calendar days after the start date, when no area objects (no time recorded, no payroll run);
 *   later it is a termination. The admission filing is then excluded rather than followed by a
 *   termination (eSocial S-3000). The window is a
 *   product reading, not a statutory period: `br.people.no-show-window`.
 * - **Reasons compensable at the data-base**: the reason classes whose increases a later Collective
 *   Adjustment may offset (`domain/reasons.ts`).
 * - **Review, chains and the number** (`movement-rules.ts`, over the dataset
 *   `people.movement-rules` in force on the fact date): the Acceptance of an amendment (CLT art.
 *   468) or of the consent to a transfer (art. 469), the position-of-trust, demotion and pay
 *   warnings, the term rules on an extension, the S-2206 deadline, the substitution pay of an
 *   Acting Manager; the chain rules (arts. 452, Lei 6.019/1974 arts. 5-D and 10); the Registration
 *   Number presumed transmitted from the start. Every review pins Tabela 01 and the rules. The
 *   review is `partial`: it checks no pay rule (there are no pay facts) and no filing beyond the
 *   S-2206 deadline.
 * - **Filings.** No employment filing (S-2200) for a kind other than `employee`: those are workers
 *   without an employment bond, reported (when at all) by S-2300 (capability note).
 *
 * Not legal advice; the points a specialist must confirm are in `../needs-validation.ts`.
 */
import { type DatasetPin, implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { type ContractTypeRule, type MovementReview, type PeopleRelationshipPort, RELATIONSHIP_KINDS, type WorkerCategory, peopleRelationshipPort } from '../../../areas/people/ports';
import { br } from '../pack';
import { brAdmissionTypes } from './datasets/admission-types';
import { brMovementRules } from './datasets/movement-rules';
import { brTerminationMotives } from './datasets/termination-motives';
import { brWorkerCategories } from './datasets/worker-categories';
import { DEFAULT_CATEGORIES, categoryRule, kindOfCategory } from './domain/categories';
import {
  type MovementRulesContent, type RulesReview, reviewActing, reviewMovement as reviewByRules, validateChain as chainByRules, vetoNumberCorrection as vetoByRules,
} from './movement-rules';
import { COMPENSABLE_AT_DATA_BASE } from './domain/reasons';

const KEYS = 'huvela.pack.br.people';
const RULES = 'huvela.pack.br.people.rules';

/** Every Tabela 01 row of every version as a Worker Category; a code the pack cannot place fails at boot. */
function categories(): WorkerCategory[] {
  return brWorkerCategories.dataset.versions.flatMap(version => version.content.rows.map((row): WorkerCategory => {
    const kind = kindOfCategory(row.code);
    if (!kind) throw new TypeError(`Tabela 01 code ${row.code} (version ${version.version}) has no Relationship Kind in the br pack`);
    const rule = categoryRule(row.code);
    return {
      code: row.code,
      kind,
      labelKey: `${KEYS}.categories.category_${row.code}`,
      narrows: rule.narrows,
      requiredFields: rule.requiredFields,
      default: DEFAULT_CATEGORIES[kind] === row.code,
      tableVersion: version.version,
      validFrom: LocalDate.parse(row.validFrom),
      validTo: row.validTo === null ? null : LocalDate.parse(row.validTo),
    };
  }));
}

const EMPLOYEE = ['employee'] as const;
const OTHERS = ['officer', 'contractor', 'external_worker'] as const;
const term = (subtype: string | null): string => `${KEYS}.contract_types.${subtype ?? 'fixed_term'}`;

const CONTRACT_TYPES: readonly ContractTypeRule[] = [
  { type: 'indefinite', subtype: null, labelKey: `${KEYS}.contract_types.indefinite`, kinds: [...EMPLOYEE, ...OTHERS], maxDuration: null, maxExtensions: null, convertsTo: null, watchEnd: false },
  { type: 'fixed_term', subtype: null, labelKey: term(null), kinds: [...EMPLOYEE], maxDuration: { months: 24 }, maxExtensions: 1, convertsTo: 'indefinite', watchEnd: true },
  { type: 'fixed_term', subtype: 'trial', labelKey: term('trial'), kinds: [...EMPLOYEE], maxDuration: { days: 90 }, maxExtensions: 1, convertsTo: 'indefinite', watchEnd: true },
  // needs-validation: br.people.term-limits
  { type: 'fixed_term', subtype: 'apprenticeship', labelKey: term('apprenticeship'), kinds: [...EMPLOYEE], maxDuration: { months: 24 }, maxExtensions: 0, convertsTo: 'indefinite', watchEnd: true },
  { type: 'fixed_term', subtype: 'temporary', labelKey: term('temporary'), kinds: [...EMPLOYEE], maxDuration: { days: 270 }, maxExtensions: 1, convertsTo: null, watchEnd: true },
  { type: 'fixed_term', subtype: 'internship', labelKey: term('internship'), kinds: ['intern'], maxDuration: { months: 24 }, maxExtensions: null, convertsTo: null, watchEnd: true },
  { type: 'fixed_term', subtype: 'mandate', labelKey: term('mandate'), kinds: [...OTHERS], maxDuration: null, maxExtensions: null, convertsTo: null, watchEnd: true },
];

const relationship: PeopleRelationshipPort = {
  categories: categories(),
  contractTypes: CONTRACT_TYPES,
  // needs-validation: br.people.numbering-without-bond
  numbering: Object.fromEntries(RELATIONSHIP_KINDS.map(kind => [kind, kind === 'employee' ? 'series' : 'none'])) as PeopleRelationshipPort['numbering'],
  termEndingLeadDays: 30,
  // needs-validation: br.people.no-show-window
  noShowWindowDays: 10,
  compensableAtDataBase: COMPENSABLE_AT_DATA_BASE,
  reviewMovement(proposal, context, date) {
    const categories = readDataset(brWorkerCategories, date);
    const pins: DatasetPin[] = categories.status === 'found' ? [categories.pin] : [];
    return withRules(date, pins, content => (proposal.proposal === 'acting_appointment' ? reviewActing(proposal) : reviewByRules(content, proposal, context)));
  },
  validateChain(predecessor, successor, date) {
    const rules = readDataset(brMovementRules, date);
    if (rules.status !== 'found') return { verdict: 'warn', findings: [{ code: 'br.rules_not_in_force', labelKey: `${RULES}.findings.rules_not_in_force` }], used: [] };
    return { ...chainByRules(rules.content, predecessor, successor), used: [rules.pin] };
  },
  vetoNumberCorrection(subject, date) {
    const rules = readDataset(brMovementRules, date);
    return { ...vetoByRules(subject, date), used: rules.status === 'found' ? [rules.pin] : [] };
  },
};

/**
 * Runs the rules of the version in force on the fact date and adds the pins; outside the dataset's
 * coverage nothing is checked and the review says so.
 */
function withRules(date: LocalDate, pins: readonly DatasetPin[], run: (content: MovementRulesContent) => RulesReview): MovementReview {
  const rules = readDataset(brMovementRules, date);
  if (rules.status !== 'found') {
    return { errors: [], warnings: [{ code: 'br.rules_not_in_force', labelKey: `${RULES}.findings.rules_not_in_force` }], acceptances: [], documents: [], deadlines: [], statutory: 'partial', used: pins };
  }
  return { ...run(rules.content), documents: [], statutory: 'partial', used: [...pins, rules.pin] };
}

/**
 * Tabela 01 as Worker Categories, the contract-term rules and the numbering policy, the review of
 * Movements and chains. Partial: the notes name each rule that waits for a later area.
 */
export const brPeopleRelationship = implementPort(br, peopleRelationshipPort, relationship, {
  level: 'partial',
  notes: [
    `${RULES}.notes.review`,
    `${RULES}.notes.pay_rules_wait`,
    `${RULES}.notes.filings_wait`,
    `${RULES}.notes.number_presumed`,
    `${RULES}.notes.quarantine_settings_wait`,
    'huvela.pack.br.people.notes.no_employment_filing',
  ],
});

/** The people datasets the relationship port, its rules and the chain codes read, registered with it. */
export const brRelationshipDatasets = [brWorkerCategories, brTerminationMotives, brAdmissionTypes, brMovementRules];
