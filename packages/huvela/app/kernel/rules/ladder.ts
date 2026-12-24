/**
 * A resolved Rule Parameter as a layer ladder (ADR 0005): the statutory floor, then Collective
 * Agreements, Company Policies and individual agreements, each layer with the candidates it
 * offered, the winner marked by its position, and, when the winner is not the law, how its value
 * compares with the legal limit or with the law's own value. Pure: no Vue, no Nuxt.
 *
 * The ladder shows what the resolver decided; it never ranks anything itself. Which candidate won is
 * the pack's precedence (`resolution.winner`); the comparison only explains the winner's value.
 */
import type { Candidate, CandidateSourceKind, FloorCheck, Resolution, RuleValue } from './types';

/** The layers in the order the ladder draws them, the floor first. */
export const LADDER_LAYERS: readonly CandidateSourceKind[] = ['statutory', 'collective_agreement', 'company_policy', 'individual_agreement'];

/** One candidate on its layer. */
export interface LadderStep {
  readonly candidate: Candidate;
  readonly winner: boolean;
  /** One of the candidates the pack could not rank. */
  readonly conflicted: boolean;
  /** The legal limits the pack checked on this candidate. */
  readonly checks: readonly FloorCheck[];
}

export interface LadderLayer {
  readonly source: CandidateSourceKind;
  /** 1-based, the statutory floor first. */
  readonly position: number;
  readonly steps: readonly LadderStep[];
  /** The winner is on this layer. */
  readonly winner: boolean;
}

/**
 * Why the winner's value is what it is, against the law:
 * - `statutory`: the law's own value applies;
 * - `improves`: the winner passes a legal limit with room to spare (`difference`, in the
 *   parameter's unit; a rate's difference is a fraction, shown in percentage points);
 * - `at_limit`: the winner equals the legal limit it was checked against;
 * - `same_as_law` / `differs_from_law`: no limit was checked, and the law sets this value (or
 *   another one);
 * - `no_law`: the law sets no value and no limit was checked.
 */
export type LadderExplanation
  = | { readonly kind: 'statutory' }
    | { readonly kind: 'improves'; readonly bound: 'minimum' | 'maximum'; readonly limit: RuleValue; readonly difference: RuleValue; readonly reference: string }
    | { readonly kind: 'at_limit'; readonly bound: 'minimum' | 'maximum'; readonly limit: RuleValue; readonly reference: string }
    | { readonly kind: 'same_as_law'; readonly statutory: RuleValue }
    | { readonly kind: 'differs_from_law'; readonly statutory: RuleValue }
    | { readonly kind: 'no_law' };

export interface Ladder {
  readonly layers: readonly LadderLayer[];
  /** The winning candidate with its layer, or `null` when nothing was resolved. */
  readonly winner: { readonly candidate: Candidate; readonly source: CandidateSourceKind; readonly position: number } | null;
  /** Set only with a winner. */
  readonly explanation: LadderExplanation | null;
}

type Provenance = Pick<Resolution, 'winner' | 'candidates' | 'floorChecks' | 'conflict'>;

/** The resolution as ordered layers, with the winner and the explanation of its value. */
export function ladder(provenance: Provenance): Ladder {
  const winnerId = provenance.winner?.id ?? null;
  const layers = LADDER_LAYERS.map((source, index): LadderLayer => {
    const steps = provenance.candidates
      .filter(candidate => candidate.source === source)
      .map((candidate): LadderStep => ({
        candidate,
        winner: candidate.id === winnerId,
        conflicted: provenance.conflict.includes(candidate.id),
        checks: provenance.floorChecks.filter(check => check.candidateId === candidate.id),
      }));
    return { source, position: index + 1, steps, winner: steps.some(step => step.winner) };
  });
  const winning = layers.find(layer => layer.winner);
  const candidate = winning?.steps.find(step => step.winner)?.candidate ?? null;
  if (!winning || !candidate) return { layers, winner: null, explanation: null };
  return {
    layers,
    winner: { candidate, source: winning.source, position: winning.position },
    explanation: explain(candidate, provenance),
  };
}

function explain(winner: Candidate, provenance: Provenance): LadderExplanation {
  if (winner.source === 'statutory') return { kind: 'statutory' };
  const value = winner.value;
  const checks = provenance.floorChecks.filter(check => check.candidateId === winner.id && check.passed);
  if (value !== null) {
    for (const check of checks) {
      const inside = room(value, check);
      if (inside && !inside.equal) return { kind: 'improves', bound: check.bound, limit: check.limit, difference: inside.difference, reference: check.reference };
    }
    const equal = checks.find(check => room(value, check)?.equal === true);
    if (equal) return { kind: 'at_limit', bound: equal.bound, limit: equal.limit, reference: equal.reference };
  }
  const law = provenance.candidates.find(candidate => candidate.source === 'statutory' && candidate.value !== null);
  if (!law || law.value === null) return { kind: 'no_law' };
  return compare(value, law.value) === 0 ? { kind: 'same_as_law', statutory: law.value } : { kind: 'differs_from_law', statutory: law.value };
}

type Room
  = | { readonly equal: true }
    | { readonly equal: false; readonly difference: RuleValue };

/** How far a value is inside a limit, or `null` when the two cannot be compared or the value is outside. */
function room(value: RuleValue, check: FloorCheck): Room | null {
  const order = compare(value, check.limit);
  if (order === null) return null;
  if (order === 0) return { equal: true };
  if ((check.bound === 'minimum' && order < 0) || (check.bound === 'maximum' && order > 0)) return null;
  const gap = difference(value, check.limit);
  return gap === null ? null : { equal: false, difference: gap };
}

/** A number or a decimal string as an exact scaled integer. */
interface Exact {
  readonly digits: bigint;
  readonly places: number;
}

function exact(value: RuleValue): Exact | null {
  if (typeof value === 'boolean') return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const digits = BigInt(`${whole}${fraction}`);
  return { digits: sign === '-' ? -digits : digits, places: fraction.length };
}

const rescale = (value: Exact, places: number) => value.digits * 10n ** BigInt(places - value.places);

/** `-1`, `0` or `1`; booleans compare only for equality (`0`, or `null` when they differ). */
function compare(a: RuleValue | null, b: RuleValue): number | null {
  if (a === null) return null;
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b ? 0 : null;
  const left = exact(a);
  const right = exact(b);
  if (!left || !right) return null;
  const places = Math.max(left.places, right.places);
  const x = rescale(left, places);
  const y = rescale(right, places);
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/** `|a - b|`, exactly: a decimal string when either side is a string, else a number. */
function difference(a: RuleValue, b: RuleValue): RuleValue | null {
  const left = exact(a);
  const right = exact(b);
  if (!left || !right) return null;
  const places = Math.max(left.places, right.places);
  let gap = rescale(left, places) - rescale(right, places);
  if (gap < 0n) gap = -gap;
  const padded = gap.toString().padStart(places + 1, '0');
  const whole = padded.slice(0, padded.length - places);
  const fraction = padded.slice(padded.length - places).replace(/0+$/, '');
  const text = fraction ? `${whole}.${fraction}` : whole;
  return typeof a === 'string' || typeof b === 'string' ? text : Number(text);
}
