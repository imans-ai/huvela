/**
 * What an area and a Country Pack build Rule Parameters with (ADR 0005, ADR 0010). Packs import this
 * file, the pure kernel modules and their own files, nothing else; an area declares its parameters
 * in its own `ports.ts` with `defineRuleParameter`, so that packs can implement them.
 *
 * - `defineRuleParameter({ key, type, unit, labelKey, qualifiers?, example? })`: a typed
 *   parameter, declared once by the area that reads it and registered from its composition file.
 *   Types: `rate`, `integer`, `duration`, `boolean`, `money` (with a money unit such as
 *   `per_month`), `date`, `month_day`. `qualifiers` is a closed schema (`{ job: { kind: 'id' },
 *   hours_band: { kind: 'code', values: [...] } }`): sources then offer rows and the resolver picks
 *   the row for the qualifier values asked.
 * - `implementRuleParameter(pack, parameter, rules, { from?, until? })`: a pack's rules for one
 *   parameter over a period: the Statutory Dataset it reads, the statutory value in it, and the
 *   pure precedence function that ranks the candidates and checks the floors. Registered from the
 *   rules module's composition file.
 * - The value helpers (`parseRuleValue`, `compareRuleValues`, which answers `null` for money in
 *   different currencies or units, `sameRuleValue`, `ruleValueKey`) and the types a precedence
 *   function reads and answers.
 *
 * - The agreements port (`agreementsPort`): a pack's instruments, its limits on an agreement's term
 *   and its applicability proposer, implemented in the pack's `agreements/` sub-folder with
 *   `implementPort`. The kernel takes the first step of every proposal itself (`scopeCovering`) and
 *   asks the pack only about targets the scope covers.
 *
 * The `worktime.*` parameters (the overtime premium, the hour-bank compensation window and the rest
 * of the working-time catalogue) are declared by the `worktime` area.
 */
import { type CountryPack, type StatutoryDataset, definePort } from '../country';
import { LocalDate } from '../time';
import type { ApplicabilityProposal, CoveredQuestion } from './domain/agreements';
import type { CandidateFacts, ParameterRules, PrecedenceDecision, PrecedenceInput, RuleParameter } from './domain/decide';
import { type QualifierSchema, checkQualifierSchema } from './domain/qualifiers';
import { RULE_UNITS, RULE_VALUE_TYPES, type RuleUnit, type RuleValue, type RuleValueType, unitFits } from './domain/values';

export type {
  Candidate, CandidateFacts, CandidateOrigin, CandidateRow, CandidateSourceKind, FloorCheck, ParameterRules, PrecedenceDecision, PrecedenceInput,
  RuleParameter, RulesDatasetPin,
} from './domain/decide';
export { CANDIDATE_SOURCES } from './domain/decide';
export type { QualifierSchema, QualifierSpec, QualifierValues } from './domain/qualifiers';
export type { MoneyUnit, MoneyValue, RuleUnit, RuleValue, RuleValueType } from './domain/values';
export {
  MONEY_UNITS, RULE_UNITS, RULE_VALUE_TYPES, comparableRuleValues, compareRuleValues, parseRuleValue, ruleValueKey, sameRuleValue,
} from './domain/values';
export type {
  ApplicabilityProposal, ApplicabilityQuestion, ApplicabilityTarget, CoveredQuestion, ProposalOutcome, ScopeCoverage, ScopeLine,
} from './domain/agreements';
export { scopeCovering } from './domain/agreements';

/** What a dataset file may hold (the country module's JSON value), read off its dataset type. */
type JsonValue = StatutoryDataset['dataset']['versions'][number]['content'];

const PARAMETER_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/**
 * Declares a Rule Parameter: `key` is `<module>.<name>`; the unit must fit the type (a money unit
 * for `money`, `none` for `date` and `month_day`); `qualifiers`, when given, is the closed schema
 * of the rows its sources may offer.
 */
export function defineRuleParameter(definition: {
  key: string;
  type: RuleValueType;
  unit: RuleUnit;
  labelKey: string;
  qualifiers?: QualifierSchema;
  example?: boolean;
}): RuleParameter {
  if (!PARAMETER_KEY.test(definition.key)) throw new Error(`A Rule Parameter key is <module>.<name>, such as worktime.overtime_premium, not "${definition.key}"`);
  if (!RULE_VALUE_TYPES.includes(definition.type)) throw new Error(`Rule Parameter ${definition.key}: "${definition.type}" is not a value type`);
  if (!RULE_UNITS.includes(definition.unit) || !unitFits(definition.type, definition.unit)) {
    throw new Error(`Rule Parameter ${definition.key}: the unit "${definition.unit}" does not fit the type ${definition.type}`);
  }
  return Object.freeze({
    key: definition.key,
    type: definition.type,
    unit: definition.unit,
    labelKey: definition.labelKey,
    qualifiers: checkQualifierSchema(definition.key, definition.qualifiers ?? {}),
    example: definition.example ?? false,
  });
}

/** A pack's rules for one parameter over a period, as the rules module's composition registers them. */
export interface ParameterImplementation {
  readonly pack: CountryPack;
  readonly parameter: RuleParameter;
  readonly rules: ParameterRules;
  /** First and last fact dates covered; open when `null`. */
  readonly from: LocalDate | null;
  readonly until: LocalDate | null;
}

/** What a pack writes for one parameter. `C` is the content of its dataset. */
export interface ParameterRulesDefinition<C extends JsonValue> {
  /** The pack's Statutory Dataset the rules read, if the law sets anything for the parameter. */
  readonly dataset?: StatutoryDataset<C>;
  /** The statutory candidate from the dataset in force, or `null` when the law sets no value. */
  readonly statutory?: (content: C) => { value: RuleValue; reference: string; facts?: CandidateFacts } | null;
  /** Ranks the candidates and checks the floors; pure. */
  readonly precedence: (input: PrecedenceInput<C>) => PrecedenceDecision;
}

/** A pack's rules for one parameter, from `from` until `until` (both optional, `YYYY-MM-DD`). */
export function implementRuleParameter<C extends JsonValue>(
  pack: CountryPack,
  parameter: RuleParameter,
  definition: ParameterRulesDefinition<C>,
  options: { from?: string; until?: string } = {},
): ParameterImplementation {
  if (definition.statutory && !definition.dataset) throw new Error(`Pack ${pack.code}, ${parameter.key}: a statutory value needs the dataset it is read from`);
  const rules: ParameterRules<C> = {
    datasetKey: definition.dataset?.dataset.key ?? null,
    statutory: definition.statutory ?? null,
    statutoryLabelKey: definition.dataset?.labelKey ?? null,
    precedence: definition.precedence,
  };
  return Object.freeze({
    pack,
    parameter,
    rules: rules as unknown as ParameterRules,
    from: options.from === undefined ? null : LocalDate.parse(options.from),
    until: options.until === undefined ? null : LocalDate.parse(options.until),
  });
}

// ---------------------------------------------------------------------------------------------
// Collective Agreements

/** An instrument a pack knows: an enterprise-level one (an ACT) or a category-level one (a CCT). */
export interface AgreementInstrument {
  readonly code: string;
  readonly labelKey: string;
  readonly level: 'enterprise' | 'category';
}

/** A limit the pack puts on an agreement, on the field it names. */
export interface AgreementIssue {
  readonly field: 'validTo' | 'instrument';
  /** Copy key of the refusal. */
  readonly ruleKey: string;
  readonly params?: Readonly<Record<string, string>>;
}

/** What a pack implements for Collective Agreements. */
export interface AgreementRules {
  /** The instruments an agreement of this pack may be, in the order a form shows them. */
  readonly instruments: readonly AgreementInstrument[];
  /** The legal limits on an agreement's term (inclusive dates); an empty list accepts it. */
  checkTerm(input: { readonly instrument: string; readonly validFrom: LocalDate; readonly validTo: LocalDate | null }): readonly AgreementIssue[];
  /**
   * Proposes whether the agreement applies to a target its scope covers, on a date inside its term;
   * a person decides. The kernel answers the rest itself (`scopeCovering`).
   */
  propose(question: CoveredQuestion): ApplicabilityProposal;
}

/** The agreements port: not statutory, so the `generic` pack implements it too. */
export const agreementsPort = definePort<AgreementRules>({
  name: 'rules.agreements',
  statutory: false,
  labelKey: 'huvela.agreements.port',
});
