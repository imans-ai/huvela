import { describe, expect, it } from 'vitest';
import { LADDER_LAYERS, ladder } from '../../app/kernel/rules/ladder';
import type { Candidate, CandidateSourceKind, FloorCheck, Resolution, RuleValue } from '../../app/kernel/rules/types';

/**
 * The layer ladder of a resolved Rule Parameter: the four layers in order with their candidates,
 * the winner marked on its layer, and the winner's value explained against the law.
 */
const candidate = (id: string, source: CandidateSourceKind, value: RuleValue | null): Candidate => ({
  id,
  source,
  value,
  validFrom: '2026-01-01',
  validTo: null,
  origin: { labelKey: `x.${source}`, label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
});

const minimum = (candidateId: string, limit: RuleValue, passed = true): FloorCheck => ({ candidateId, bound: 'minimum', limit, passed, reference: 'CF art. 7º, XVI' });
const maximum = (candidateId: string, limit: RuleValue, passed = true): FloorCheck => ({ candidateId, bound: 'maximum', limit, passed, reference: 'CLT art. 59, § 5º' });

type Provenance = Pick<Resolution, 'winner' | 'candidates' | 'floorChecks' | 'conflict'>;

function provenance(candidates: Candidate[], winnerId: string | null, floorChecks: FloorCheck[] = [], conflict: string[] = []): Provenance {
  return { candidates, winner: candidates.find(item => item.id === winnerId) ?? null, floorChecks, conflict };
}

const law = candidate('statutory', 'statutory', '0.5');
const policy = candidate('company_policy:v1', 'company_policy', '0.6');

describe('ladder', () => {
  it('orders the layers from the statutory floor up, each with its own candidates, empty layers kept', () => {
    const result = ladder(provenance([policy, law], policy.id, [minimum(policy.id, '0.5')]));
    expect(result.layers.map(layer => [layer.source, layer.position])).toEqual([
      ['statutory', 1], ['collective_agreement', 2], ['company_policy', 3], ['individual_agreement', 4],
    ]);
    expect(LADDER_LAYERS).toEqual(result.layers.map(layer => layer.source));
    expect(result.layers[0]!.steps.map(step => step.candidate.id)).toEqual(['statutory']);
    expect(result.layers[1]!.steps).toEqual([]);
    expect(result.layers[2]!.steps[0]!.checks).toEqual([minimum(policy.id, '0.5')]);
  });

  it('marks the winner on its layer and by position', () => {
    const result = ladder(provenance([law, policy], policy.id, [minimum(policy.id, '0.5')]));
    expect(result.winner).toEqual({ candidate: policy, source: 'company_policy', position: 3 });
    expect(result.layers.map(layer => layer.winner)).toEqual([false, false, true, false]);
    expect(result.layers[2]!.steps[0]!.winner).toBe(true);
    expect(result.layers[0]!.steps[0]!.winner).toBe(false);
  });

  it('explains an improvement over a minimum exactly, as a fraction for a rate', () => {
    expect(ladder(provenance([law, policy], policy.id, [minimum(policy.id, '0.5')])).explanation)
      .toEqual({ kind: 'improves', bound: 'minimum', limit: '0.5', difference: '0.1', reference: 'CF art. 7º, XVI' });
    const odd = candidate('collective_agreement:c1', 'collective_agreement', '0.725');
    expect(ladder(provenance([law, odd], odd.id, [minimum(odd.id, '0.5')])).explanation).toMatchObject({ kind: 'improves', difference: '0.225' });
  });

  it('explains a value below a maximum as an improvement, in the parameter\'s numbers', () => {
    const window = candidate('individual_agreement:i1', 'individual_agreement', 6);
    expect(ladder(provenance([window], window.id, [maximum(window.id, 12)])).explanation)
      .toEqual({ kind: 'improves', bound: 'maximum', limit: 12, difference: 6, reference: 'CLT art. 59, § 5º' });
  });

  it('says when the winner sits on the limit', () => {
    const same = candidate('company_policy:v2', 'company_policy', '0.50');
    expect(ladder(provenance([law, same], same.id, [minimum(same.id, '0.5')])).explanation)
      .toEqual({ kind: 'at_limit', bound: 'minimum', limit: '0.5', reference: 'CF art. 7º, XVI' });
  });

  it('falls back to the law\'s value when no limit was checked, and says when the law sets none', () => {
    expect(ladder(provenance([law, policy], policy.id)).explanation).toEqual({ kind: 'differs_from_law', statutory: '0.5' });
    const equal = candidate('company_policy:v3', 'company_policy', '0.5');
    expect(ladder(provenance([law, equal], equal.id)).explanation).toEqual({ kind: 'same_as_law', statutory: '0.5' });
    expect(ladder(provenance([policy], policy.id)).explanation).toEqual({ kind: 'no_law' });
    const yes = candidate('company_policy:b', 'company_policy', true);
    expect(ladder(provenance([candidate('statutory', 'statutory', false), yes], yes.id)).explanation).toEqual({ kind: 'differs_from_law', statutory: false });
  });

  it('never calls a failed or outside check an improvement', () => {
    const below = candidate('company_policy:v4', 'company_policy', '0.4');
    expect(ladder(provenance([law, below], below.id, [minimum(below.id, '0.5', false)])).explanation).toEqual({ kind: 'differs_from_law', statutory: '0.5' });
  });

  it('explains the law itself, and has no winner nor explanation when nothing was resolved', () => {
    expect(ladder(provenance([law], 'statutory')).explanation).toEqual({ kind: 'statutory' });
    const narrative = candidate('collective_agreement:n', 'collective_agreement', null);
    const result = ladder(provenance([law, narrative, policy], null, [], [narrative.id, policy.id]));
    expect(result.winner).toBeNull();
    expect(result.explanation).toBeNull();
    expect(result.layers.map(layer => layer.winner)).toEqual([false, false, false, false]);
    expect(result.layers[1]!.steps[0]!.conflicted).toBe(true);
    expect(result.layers[0]!.steps[0]!.conflicted).toBe(false);
  });
});
