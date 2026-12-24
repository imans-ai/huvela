/**
 * Resolving the classification's Rule Parameters, built for scale: once per relationship and date,
 * every parameter the pack's implementation names, with what each resolution pins (status, winner,
 * source and dataset versions).
 *
 * The `rules` kernel shares database reads across the computation; `ParameterBook` keeps
 * the answers so a parameter is never resolved twice for the same relationship and date.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Resolution, type RuleValue, ruleParameterReader } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import type { ParameterValues } from '../arrangements/ports';
import type { ParameterPin } from './domain/types';

export interface ResolvedParameters {
  readonly values: ParameterValues;
  readonly pins: readonly ParameterPin[];
}

const pinValue = (value: RuleValue | null): ParameterPin['value'] => (value !== null && typeof value === 'object' ? JSON.stringify(value) : value);

function pinOf(key: string, resolution: Resolution | null): ParameterPin {
  if (!resolution) return { key, status: 'unavailable', value: null, winner: null, source: null, datasets: [] };
  return {
    key,
    status: resolution.status,
    value: resolution.status === 'resolved' ? pinValue(resolution.value) : null,
    winner: resolution.winner?.id ?? null,
    source: resolution.winner?.source ?? null,
    datasets: resolution.datasets.map(pin => `${pin.pack}@${pin.release}:${pin.key}#${pin.version}`),
  };
}

/** Resolves a set of parameters for one relationship on one date. A parameter the kernel cannot answer is `unavailable`. */
export async function resolveParameters(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; keys: readonly string[] }, read = ruleParameterReader(ctx)): Promise<ResolvedParameters> {
  const values: Record<string, RuleValue> = {};
  const unresolved: { key: string; status: string }[] = [];
  const pins: ParameterPin[] = [];
  for (const key of input.keys) {
    let resolution: Resolution | null = null;
    try {
      resolution = await read({ parameter: key, relationshipId: input.relationshipId, date: input.date });
    }
    catch {
      resolution = null;
    }
    const pin = pinOf(key, resolution);
    pins.push(pin);
    if (resolution && resolution.status === 'resolved' && resolution.value !== null) values[key] = resolution.value;
    else unresolved.push({ key, status: pin.status });
  }
  return { values: { values, unresolved }, pins };
}

/** The parameter answers of one computation, by relationship and date. */
export class ParameterBook {
  private readonly answers = new Map<string, Promise<ResolvedParameters>>();

  constructor(private readonly ctx: OperationContext, private readonly keys: readonly string[], private readonly read = ruleParameterReader(ctx)) {}

  of(relationshipId: Id, date: LocalDate): Promise<ResolvedParameters> {
    const key = `${relationshipId}:${date}`;
    let answer = this.answers.get(key);
    if (!answer) {
      answer = resolveParameters(this.ctx, { relationshipId, date, keys: this.keys }, this.read);
      this.answers.set(key, answer);
    }
    return answer;
  }
}
