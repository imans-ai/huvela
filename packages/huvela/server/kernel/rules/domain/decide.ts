/**
 * The pure core of the Rule Parameter resolver (ADR 0005): from the pack's rules for one parameter,
 * the Statutory Dataset reading and the gathered candidates, the outcome with its provenance. No
 * I/O: the resolver reads the dataset and gathers candidates, then calls `decide`.
 *
 * What the kernel guarantees whatever the pack answers:
 * - no pack rules for the parameter is `unsupported`; a dataset past its coverage is
 *   `stale_dataset`, naming the release; nothing to choose from is `needs_review`;
 * - precedence is the pack's pure function for this parameter, never a global chain;
 * - a value is never resolved without its winner, never from a candidate that could not be typed,
 *   and never from a candidate that fails a floor check;
 * - every candidate is returned with its source, and the dataset pin with the outcome;
 * - for a qualified parameter, a source's rows are narrowed to the row that matches the qualifier
 *   values asked before the pack ranks anything: no matching row is `needs_review`, more than one
 *   is a `conflict` between them, and the chosen row stays on the candidate as its provenance;
 * - money is compared only in one currency and unit: a floor check between amounts in different
 *   currencies or units is marked `mismatch` and the outcome is `needs_review`, whatever the pack said.
 */
import type { Instant, LocalDate } from '../../time';
import { type QualifierSchema, type QualifierValues, type RuleEntry, isQualifiedRows, matchingRows } from './qualifiers';
import { type RuleUnit, type RuleValue, type RuleValueType, compareRuleValues, isRuleValue } from './values';

/** One typed value the law lets vary by source, declared once by the area that reads it. */
export interface RuleParameter {
  /** `<module>.<name>`, such as `worktime.overtime_premium`. */
  readonly key: string;
  readonly type: RuleValueType;
  /** For `money`, the unit the value is usually stated in; a value carries its own. */
  readonly unit: RuleUnit;
  /** The closed qualifier schema; empty when the parameter has one value for everyone. */
  readonly qualifiers: QualifierSchema;
  /** Copy key of the parameter's name. */
  readonly labelKey: string;
  /** Registered for demonstration only, until the owning area's design session confirms it. */
  readonly example: boolean;
}

/** Where a candidate value comes from. */
export const CANDIDATE_SOURCES = ['statutory', 'collective_agreement', 'company_policy', 'individual_agreement'] as const;
export type CandidateSourceKind = (typeof CANDIDATE_SOURCES)[number];

/** The pin of a Statutory Dataset version, as the country module gives it. */
export interface RulesDatasetPin {
  readonly pack: string;
  readonly release: string;
  readonly key: string;
  readonly version: string;
  readonly hash: string;
}

/** What a calculation needs to say where a candidate came from and to find it again. */
export interface CandidateOrigin {
  /** Copy key of the kind of source or of the dataset. */
  readonly labelKey: string;
  /** A name for the record: an agreement's title, a Legal Entity's name. */
  readonly label: string | null;
  /** The legal basis or the record's note, such as `CF art. 7º, XVI`. */
  readonly reference: string | null;
  /** The dataset version, for a statutory value. */
  readonly pin: RulesDatasetPin | null;
  /** The record (a Company Policy, an agreement clause) and the version of it that was used. */
  readonly recordId: string | null;
  readonly versionId: string | null;
  readonly recordedAt: Instant | null;
}

/** Facts about a candidate a pack's precedence function may read (an agreement's instrument). */
export type CandidateFacts = Readonly<Record<string, string | number | boolean | null>>;

/** The row of a qualified value a candidate was taken from. */
export interface CandidateRow {
  /** Its place in the source's rows. */
  readonly index: number;
  /** The qualifiers the row names (a row naming none applies to everyone). */
  readonly qualifiers: QualifierValues;
}

/** One value a source offers for the parameter on the date. */
export interface Candidate {
  /** Unique in a candidate set: `statutory`, `company_policy:<version id>`, `company_policy:<version id>#<row>`. */
  readonly id: string;
  readonly source: CandidateSourceKind;
  /** `null` when the source could not be typed (a narrative clause) or has no row for the qualifiers asked: it forces review. */
  readonly value: RuleValue | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly origin: CandidateOrigin;
  readonly facts: CandidateFacts;
  /** For a qualified parameter, the row the value was taken from; `null` or absent otherwise. */
  readonly row?: CandidateRow | null;
}

/** What a source offers: a candidate whose value may be rows, for a qualified parameter. */
export interface OfferedCandidate extends Omit<Candidate, 'value' | 'row'> {
  readonly value: RuleEntry | null;
}

/** A limit the law puts on one candidate, and whether the candidate respects it. */
export interface FloorCheck {
  readonly candidateId: string;
  /** `minimum`: the value may not be lower; `maximum`: it may not be higher. */
  readonly bound: 'minimum' | 'maximum';
  readonly limit: RuleValue;
  readonly passed: boolean;
  /** The legal basis of the limit. */
  readonly reference: string;
  /**
   * Set by the kernel when the limit and the value are amounts in different currencies or units:
   * the check could not be made, `passed` is `false` and the outcome is `needs_review`.
   */
  readonly mismatch?: boolean;
}

/** What a pack's precedence function reads. `C` is the content of the pack's dataset. */
export interface PrecedenceInput<C = unknown> {
  readonly parameter: RuleParameter;
  readonly date: LocalDate;
  /** The qualifier values asked (empty for a parameter without qualifiers). */
  readonly qualifiers: QualifierValues;
  /** The statutory candidate, if any, first; then the gathered ones, rows already narrowed. */
  readonly candidates: readonly Candidate[];
  /** The dataset content in force on the date, or `null` when the rules read no dataset. */
  readonly statutory: C | null;
}

/** What a pack's precedence function answers. */
export type PrecedenceDecision
  = | { readonly status: 'resolved'; readonly winner: string; readonly floorChecks: readonly FloorCheck[] }
    | { readonly status: 'needs_review'; readonly reasonKey: string; readonly floorChecks: readonly FloorCheck[] }
    | { readonly status: 'conflict'; readonly between: readonly string[]; readonly floorChecks: readonly FloorCheck[] };

/** A pack's rules for one parameter. `C` is the content of the dataset it reads. */
export interface ParameterRules<C = unknown> {
  /** Key of the pack's Statutory Dataset the rules read, if the law sets anything. */
  readonly datasetKey: string | null;
  /** The statutory candidate from the dataset content, or `null` when the law sets no value. */
  readonly statutory: ((content: C) => { value: RuleValue; reference: string; facts?: CandidateFacts } | null) | null;
  /** The labelKey of the statutory candidate's origin (the dataset's name). */
  readonly statutoryLabelKey: string | null;
  /** Ranks the candidates and checks the floors: pure, per parameter. */
  readonly precedence: (input: PrecedenceInput<C>) => PrecedenceDecision;
}

/** The Statutory Dataset as the resolver read it on the date. */
export type StatutoryReading
  = | { readonly status: 'none' }
    | { readonly status: 'found'; readonly content: unknown; readonly pin: RulesDatasetPin }
    | { readonly status: 'stale_dataset'; readonly key: string; readonly release: string; readonly coverageUntil: LocalDate }
    | { readonly status: 'unsupported'; readonly key: string; readonly reason: string };

export const RESOLUTION_STATUSES = ['resolved', 'needs_review', 'conflict', 'unsupported', 'stale_dataset'] as const;
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number];

/** The outcome of resolving one parameter: always with every candidate and the pins used. */
export interface Decision {
  readonly status: ResolutionStatus;
  /** Set only when `resolved`. */
  readonly value: RuleValue | null;
  readonly winner: Candidate | null;
  readonly candidates: readonly Candidate[];
  readonly floorChecks: readonly FloorCheck[];
  /** The candidates the pack could not rank, when `conflict`. */
  readonly conflict: readonly string[];
  /** Why the outcome is not `resolved` (a copy key), or `null`. */
  readonly reasonKey: string | null;
  /** The dataset whose coverage ended, when `stale_dataset`. */
  readonly stale: { readonly key: string; readonly release: string; readonly coverageUntil: LocalDate } | null;
  /** The dataset versions the outcome used. */
  readonly datasets: readonly RulesDatasetPin[];
}

export interface DecideInput {
  readonly parameter: RuleParameter;
  readonly date: LocalDate;
  /** The qualifier values asked, already checked against the schema; empty or absent for none. */
  readonly qualifiers?: QualifierValues;
  /** The pack's rules for the parameter in force on the date, or `null`. */
  readonly rules: ParameterRules | null;
  readonly statutory: StatutoryReading;
  /** The candidates the registered sources gathered. */
  readonly gathered: readonly OfferedCandidate[];
}

const REASONS = {
  noPackSupport: 'huvela.rules.reasons.no_pack_support',
  staleDataset: 'huvela.rules.reasons.stale_dataset',
  noStatutoryValue: 'huvela.rules.reasons.no_statutory_value',
  noCandidate: 'huvela.rules.reasons.no_candidate',
  untyped: 'huvela.rules.reasons.untyped_candidate',
  belowFloor: 'huvela.rules.reasons.floor_violation',
  conflict: 'huvela.rules.reasons.conflict',
  noRow: 'huvela.rules.reasons.no_qualified_row',
  overlappingRows: 'huvela.rules.reasons.overlapping_rows',
  mismatch: 'huvela.rules.reasons.unit_mismatch',
} as const;

const outcome = (status: ResolutionStatus, candidates: readonly Candidate[], rest: Partial<Decision> = {}): Decision => ({
  status,
  value: null,
  winner: null,
  candidates,
  floorChecks: [],
  conflict: [],
  reasonKey: null,
  stale: null,
  datasets: [],
  ...rest,
});

function statutoryCandidate(input: DecideInput, rules: ParameterRules): Candidate | null {
  if (input.statutory.status !== 'found' || !rules.statutory) return null;
  const read = rules.statutory(input.statutory.content);
  if (!read) return null;
  return {
    id: 'statutory',
    source: 'statutory',
    value: read.value,
    validFrom: input.date,
    validTo: null,
    origin: {
      labelKey: rules.statutoryLabelKey ?? 'huvela.rules.sources.statutory',
      label: null,
      reference: read.reference,
      pin: input.statutory.pin,
      recordId: null,
      versionId: null,
      recordedAt: null,
    },
    facts: read.facts ?? {},
    row: null,
  };
}

/** Checks the pack's answer against the candidate set; a fault in a pack is a programming error. */
function checkDecision(parameter: RuleParameter, answer: PrecedenceDecision, candidates: readonly Candidate[]): void {
  const ids = new Set(candidates.map(candidate => candidate.id));
  const unknown = (id: string) => {
    if (!ids.has(id)) throw new Error(`The precedence of ${parameter.key} named an unknown candidate "${id}"`);
  };
  for (const check of answer.floorChecks) unknown(check.candidateId);
  if (answer.status === 'resolved') unknown(answer.winner);
  if (answer.status === 'conflict') answer.between.forEach(unknown);
}

/** The gathered candidates narrowed to the rows that match: scalar candidates, and the ids with no row or with several. */
function narrowRows(parameter: RuleParameter, asked: QualifierValues, gathered: readonly OfferedCandidate[]): { candidates: Candidate[]; missing: string[]; overlapping: string[] } {
  const candidates: Candidate[] = [];
  const missing: string[] = [];
  const overlapping: string[] = [];
  for (const offered of gathered) {
    const { value, ...rest } = offered;
    if (!isQualifiedRows(value)) {
      if (value !== null && !isRuleValue(parameter.type, value)) {
        throw new Error(`Candidate ${offered.id} of ${parameter.key} holds ${JSON.stringify(value)}, not a ${parameter.type} value`);
      }
      candidates.push({ ...rest, value, row: null });
      continue;
    }
    if (Object.keys(parameter.qualifiers).length === 0) throw new Error(`Candidate ${offered.id} of ${parameter.key} offers rows, but the parameter has no qualifiers`);
    const matches = matchingRows(value.rows, asked);
    if (matches.length === 0) {
      missing.push(offered.id);
      candidates.push({ ...rest, value: null, row: null });
      continue;
    }
    const ids: string[] = [];
    for (const index of matches) {
      const row = value.rows[index]!;
      if (!isRuleValue(parameter.type, row.value)) {
        throw new Error(`Row ${index} of candidate ${offered.id} of ${parameter.key} holds ${JSON.stringify(row.value)}, not a ${parameter.type} value`);
      }
      const id = `${offered.id}#${index}`;
      ids.push(id);
      candidates.push({ ...rest, id, value: row.value, row: { index, qualifiers: row.qualifiers } });
    }
    if (ids.length > 1) overlapping.push(...ids);
  }
  return { candidates, missing, overlapping };
}

/** The pack's floor checks, with the kernel's mark on those between amounts it cannot compare. */
function markMismatches(parameter: RuleParameter, checks: readonly FloorCheck[], candidates: readonly Candidate[]): FloorCheck[] {
  if (parameter.type !== 'money') return [...checks];
  return checks.map((check) => {
    const value = candidates.find(candidate => candidate.id === check.candidateId)?.value ?? null;
    if (value === null || compareRuleValues('money', value, check.limit) !== null) return check;
    return { ...check, passed: false, mismatch: true };
  });
}

/** The outcome for one parameter on one date. */
export function decide(input: DecideInput): Decision {
  const { parameter, rules, statutory } = input;
  const narrowed = narrowRows(parameter, input.qualifiers ?? {}, input.gathered);
  const gathered = narrowed.candidates;
  if (!rules) return outcome('unsupported', gathered, { reasonKey: REASONS.noPackSupport });
  if (statutory.status === 'stale_dataset') {
    return outcome('stale_dataset', gathered, {
      reasonKey: REASONS.staleDataset,
      stale: { key: statutory.key, release: statutory.release, coverageUntil: statutory.coverageUntil },
    });
  }
  if (statutory.status === 'unsupported') return outcome('unsupported', gathered, { reasonKey: REASONS.noStatutoryValue });
  const datasets = statutory.status === 'found' ? [statutory.pin] : [];
  const fromLaw = statutoryCandidate(input, rules);
  const candidates = fromLaw ? [fromLaw, ...gathered] : [...gathered];
  if (narrowed.overlapping.length > 0) {
    return outcome('conflict', candidates, { conflict: narrowed.overlapping, reasonKey: REASONS.overlappingRows, datasets });
  }
  if (narrowed.missing.length > 0) return outcome('needs_review', candidates, { reasonKey: REASONS.noRow, datasets });
  if (candidates.length === 0) return outcome('needs_review', candidates, { reasonKey: REASONS.noCandidate, datasets });

  const answer = rules.precedence({
    parameter,
    date: input.date,
    qualifiers: input.qualifiers ?? {},
    candidates,
    statutory: statutory.status === 'found' ? statutory.content : null,
  });
  checkDecision(parameter, answer, candidates);
  const floorChecks = markMismatches(parameter, answer.floorChecks, candidates);
  if (answer.status === 'conflict') {
    return outcome('conflict', candidates, { floorChecks, conflict: answer.between, reasonKey: REASONS.conflict, datasets });
  }
  if (floorChecks.some(check => check.mismatch)) return outcome('needs_review', candidates, { floorChecks, reasonKey: REASONS.mismatch, datasets });
  if (answer.status === 'needs_review') return outcome('needs_review', candidates, { floorChecks, reasonKey: answer.reasonKey, datasets });

  const winner = candidates.find(candidate => candidate.id === answer.winner)!;
  if (winner.value === null) return outcome('needs_review', candidates, { floorChecks, reasonKey: REASONS.untyped, datasets });
  if (floorChecks.some(check => check.candidateId === winner.id && !check.passed)) {
    return outcome('needs_review', candidates, { floorChecks, reasonKey: REASONS.belowFloor, datasets });
  }
  return outcome('resolved', candidates, { value: winner.value, winner, floorChecks, datasets });
}
