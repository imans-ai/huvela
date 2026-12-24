/**
 * The Rule Parameter registry: the parameters areas declared, the packs' rules for each over their
 * periods, and the candidate sources. Filled once at boot by composition files; read by the
 * resolver. Each registration returns its undo, for tests.
 */
import type { CountryPack } from '../country';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { EmploymentContext } from '../structure';
import type { Instant, LocalDate } from '../time';
import type { TimelineReading } from '../timeline';
import type { OfferedCandidate, RuleParameter } from './domain/decide';
import type { QualifierValues } from './domain/qualifiers';
import type { ParameterImplementation } from './ports';
import type { SourceReads } from './source-reads';

type Undo = () => void;
const undoAll = (undos: Undo[]): Undo => () => {
  for (const undo of undos.reverse()) undo();
};

/** What a candidate source is asked: one parameter, for one Legal Entity or relationship, on one date. */
export interface CandidateRequest {
  readonly parameter: RuleParameter;
  readonly date: LocalDate;
  /** Read what was believed at this instant instead of now. */
  readonly asKnownAt: Instant | null;
  readonly legalEntityId: Id;
  /** `null` when the question is about the Legal Entity alone (a Company Policy's outcome). */
  readonly relationshipId: Id | null;
  /** The relationship's employment context on the date; `null` with no relationship. */
  readonly context: EmploymentContext | null;
  /** The qualifier values asked, checked against the parameter's schema (the kernel picks the row). */
  readonly qualifiers: QualifierValues;
}

/**
 * What a source answers: the candidates in force (for a qualified parameter a candidate may carry
 * `{ rows }`; the kernel picks the row), and the Timeline readings it read to find them, even
 * those that yielded nothing (a withdrawn policy), so that a Period Lock can pin them.
 */
export interface SourceOffer {
  readonly candidates: readonly OfferedCandidate[];
  readonly readings: readonly TimelineReading<unknown>[];
}

/**
 * A source of candidate values: the Company Policy, the clause versions of confirmed Collective
 * Agreements and individual agreements. It returns the candidates
 * in force on the date, each with its origin, and the readings behind them; it never ranks them.
 */
export interface CandidateSource {
  /** `<module>.<source>`, such as `rules.company_policy`. */
  readonly name: string;
  gather(ctx: OperationContext, request: CandidateRequest, reads?: SourceReads): Promise<SourceOffer>;
}

const parameters = new Map<string, RuleParameter>();
/** Parameter key → pack code → implementations, by period. */
const implementations = new Map<string, Map<string, ParameterImplementation[]>>();
const sources = new Map<string, CandidateSource>();

/** Registers Rule Parameters, from the composition file of the area that declares them. A key is declared once. */
export function registerRuleParameter(...entries: RuleParameter[]): Undo {
  const undos: Undo[] = [];
  try {
    for (const parameter of entries) {
      const taken = parameters.get(parameter.key);
      if (taken === parameter) continue;
      if (taken) throw new Error(`Rule Parameter ${parameter.key} is declared twice`);
      parameters.set(parameter.key, parameter);
      undos.push(() => {
        if (parameters.get(parameter.key) === parameter) parameters.delete(parameter.key);
      });
    }
  }
  catch (error) {
    undoAll(undos)();
    throw error;
  }
  return undoAll(undos);
}

const startsBy = (entry: ParameterImplementation, day: LocalDate | null) => entry.from === null || day === null || entry.from <= day;
const overlaps = (a: ParameterImplementation, b: ParameterImplementation) => startsBy(a, b.until) && startsBy(b, a.until);

/**
 * Registers packs' rules for parameters (and the parameters), from the rules module's composition
 * file. Two periods of one pack and parameter may not overlap.
 */
export function registerRuleImplementation(...entries: ParameterImplementation[]): Undo {
  const undos: Undo[] = [];
  try {
    for (const entry of entries) {
      undos.push(registerRuleParameter(entry.parameter));
      const byPack = implementations.get(entry.parameter.key) ?? new Map<string, ParameterImplementation[]>();
      implementations.set(entry.parameter.key, byPack);
      const current = byPack.get(entry.pack.code) ?? [];
      if (current.includes(entry)) continue;
      if (current.some(other => overlaps(other, entry))) {
        throw new Error(`Pack ${entry.pack.code} has overlapping rules for ${entry.parameter.key}`);
      }
      byPack.set(entry.pack.code, [...current, entry]);
      undos.push(() => byPack.set(entry.pack.code, (byPack.get(entry.pack.code) ?? []).filter(item => item !== entry)));
    }
  }
  catch (error) {
    undoAll(undos)();
    throw error;
  }
  return undoAll(undos);
}

/** Registers a candidate source; a name is taken once. */
export function registerCandidateSource(source: CandidateSource): Undo {
  const taken = sources.get(source.name);
  if (taken === source) return () => {};
  if (taken) throw new Error(`Candidate source ${source.name} is registered twice`);
  sources.set(source.name, source);
  return () => {
    if (sources.get(source.name) === source) sources.delete(source.name);
  };
}

/** A registered parameter by key, or `invalid_input` on the field `parameter`. */
export function ruleParameter(parameter: RuleParameter | string): RuleParameter {
  const key = typeof parameter === 'string' ? parameter : parameter.key;
  const found = parameters.get(key);
  if (!found) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.rules.errors.unknown_parameter',
      params: { parameter: key },
      message: `rules: no Rule Parameter ${key} is registered`,
      details: { issues: [{ path: ['parameterKey'], code: 'unknown_parameter', message: 'huvela.rules.errors.unknown_parameter' }] },
    });
  }
  return found;
}

/** Every registered parameter, by key. */
export function ruleParameters(): readonly RuleParameter[] {
  return [...parameters.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** The pack's rules for a parameter in force on a date, or `null`. */
export function implementationOn(pack: CountryPack, parameter: RuleParameter, on: LocalDate): ParameterImplementation | null {
  const entries = implementations.get(parameter.key)?.get(pack.code) ?? [];
  return entries.find(entry => (entry.from === null || entry.from <= on) && (entry.until === null || on <= entry.until)) ?? null;
}

/** The registered candidate sources, by name. */
export function candidateSources(): readonly CandidateSource[] {
  return [...sources.values()].sort((a, b) => a.name.localeCompare(b.name));
}
